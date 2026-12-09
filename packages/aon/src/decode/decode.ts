// Strict AON Text decoder (doc 05 §7). Resource limits are checked before allocation; semantic errors
// (counts, codecs, types, references, registry) are reported with stable codes even for grammatical input.
import { AONError, excerpt, type AONErrorCode } from "../errors.ts";
import { resolveLimits, type DecodeLimits } from "../limits.ts";
import type { AONObject, AONValue, ContextDecodeOptions, DecodeOptions, RegistrySnapshot } from "../types.ts";
import { ISO_MS_RE, KEYENTRY_RE, NUMBER_RE, UUID_RE, defineProp, isoFromMs } from "../shared/text.ts";
import { parseStrictJSON, scanJSONValue } from "../shared/json.ts";
import { base64UrlToHex, uuidFromBase58 } from "../shared/binary.ts";
import { verifyRegistry } from "../registry.ts";

interface Line {
  depth: number;
  text: string;
  no: number;
}
const NON_CORE = new Set(["dict", "rle", "sparse", "delta", "uuid58", "hex64", "rows"]);
const ALIAS_RE = /^([A-Z]{1,3})([1-9][0-9]*)$/;
const DEC_LIT = /^-?(0|[1-9][0-9]*)(\.[0-9]+)?$/;
const INT_LIT = /^-?(0|[1-9][0-9]*)$/;
const DATETIME_LIT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,9})?(Z|[+-]\d{2}:\d{2})$/;
const DATE_LIT = /^\d{4}-\d{2}-\d{2}$/;
const DURATION_LIT = /^-?P(?!$)(\d+Y)?(\d+M)?(\d+W)?(\d+D)?(T(?=\d)(\d+H)?(\d+M)?(\d+(\.\d+)?S)?)?$/;
const B64U_LIT = /^[A-Za-z0-9_-]*$/;

type Spec =
  | { kind: "label"; prefix: string; implicit: boolean }
  | { kind: "labelfield"; key: string; prefix: string }
  | { kind: "gen"; key: string; gen: (i: number) => AONValue }
  | { kind: "ref"; key: string; prefix: string }
  | { kind: "group"; key: string; sub: Spec[] }
  | { kind: "subtable"; key: string; sub: Spec[] }
  | { kind: "cell"; key: string; type?: string; pre?: string; dict?: AONValue[]; keyed?: true };

/** Cells a spec list consumes per row: codec leaves and implicit labels take none, groups flatten, sub-tables take one. */
/**
 * Upper bound on the field specs in a table header, nested groups and sub-tables included: commas outside quoted
 * strings and codec argument lists, plus one. One linear pass, run before any spec is parsed (T9).
 */
function headerFieldCount(h: string): number {
  let count = 1;
  let paren = 0;
  let q = false;
  for (let i = 0; i < h.length; i++) {
    const c = h.charCodeAt(i);
    if (q) {
      if (c === 92)
        i++; // backslash escape
      else if (c === 34) q = false;
    } else if (c === 34) q = true;
    else if (c === 40) paren++;
    else if (c === 41) paren--;
    else if (c === 44 && paren <= 0) count++;
  }
  return count;
}

function countCells(list: Spec[]): number {
  return list.reduce(
    (a, s) => a + (s.kind === "gen" || (s.kind === "label" && s.implicit) ? 0 : s.kind === "group" ? countCells(s.sub) : 1),
    0,
  );
}
const MAX_SUB_DEPTH = 8;

interface PendingRef {
  target: Record<string, unknown>;
  key: string;
  alias: string;
  line: number;
}

class Decoder {
  readonly lines: Line[];
  i = 0;
  delim = ",";
  readonly declared = new Set<string>();
  readonly namespaces = new Map<string, readonly string[]>();
  readonly pending: PendingRef[] = [];
  totalValues = 0;
  /** characters of string values that codecs, prefixes and references add beyond the document text (T1) */
  expanded = 0;
  context = false;
  headerRegistry?: { id: string; rhash: string };

  constructor(
    text: string,
    readonly limits: DecodeLimits,
    readonly registry?: RegistrySnapshot,
  ) {
    if (text.length > limits.maxDocumentLength)
      throw new AONError("AON_E_LIMIT_DOCUMENT_BYTES", `document longer than ${limits.maxDocumentLength}`);
    if (text.includes("\r")) throw new AONError("AON_E_SYNTAX_LINE_END", "CR line endings are not allowed; use LF");
    const raw = text.split("\n");
    this.lines = [];
    for (let n = 0; n < raw.length; n++) {
      const l = raw[n]!;
      if (l.length > limits.maxLineLength)
        throw new AONError("AON_E_LIMIT_LINE_LENGTH", `line longer than ${limits.maxLineLength}`, { line: n + 1 });
      const body = l.trimStart();
      if (body === "" || body.startsWith("#")) continue;
      const lead = l.slice(0, l.length - body.length);
      if (lead.includes("\t")) throw new AONError("AON_E_SYNTAX_INDENT", "tab in indentation", { line: n + 1 });
      if (lead.length % 2) throw new AONError("AON_E_SYNTAX_INDENT", "indentation must be a multiple of 2 spaces", { line: n + 1 });
      if (/[ \t]$/.test(body)) throw new AONError("AON_E_SYNTAX_TRAILING_SPACE", "trailing whitespace", { line: n + 1 });
      const depth = lead.length / 2;
      if (depth > limits.maxDepth) throw new AONError("AON_E_LIMIT_DEPTH", `indentation depth exceeds ${limits.maxDepth}`, { line: n + 1 });
      this.lines.push({ depth, text: body, no: n + 1 });
    }
  }

  fail(code: AONErrorCode, msg: string, line?: Line | number): never {
    const no = typeof line === "number" ? line : (line ?? this.lines[this.i])?.no;
    throw new AONError(code, msg, no !== undefined ? { line: no } : {});
  }
  peek(): Line | undefined {
    return this.lines[this.i];
  }

  // ── header & legends ──
  header(): void {
    const l = this.peek();
    if (!l || !l.text.startsWith("@aon")) return;
    if (l.depth !== 0) this.fail("AON_E_SYNTAX_HEADER", "header must not be indented", l);
    const parts = l.text.split(" ");
    if (parts[0] !== "@aon" || !/^\d+\.\d+$/.test(parts[1] ?? "")) this.fail("AON_E_SYNTAX_HEADER", "expected `@aon <major>.<minor>`", l);
    const [major, minor] = parts[1]!.split(".").map(Number) as [number, number];
    if (major !== 0 || minor > 1)
      this.fail("AON_E_UNSUPPORTED_VERSION", `format version ${parts[1]} is not supported (this decoder reads 0.0–0.1)`, l);
    let rhash: string | undefined;
    let id: string | undefined;
    for (const p of parts.slice(2)) {
      const m = /^(profile|codecs|registry|rhash|delim)=(.+)$/.exec(p);
      if (!m) this.fail("AON_E_SYNTAX_HEADER", `unknown header parameter ${excerpt(p, 32)}`, l);
      const [, k, v] = m;
      if (k === "profile") {
        if (v !== "text" && v !== "context") this.fail("AON_E_SYNTAX_HEADER", `unknown profile ${excerpt(v!, 32)}`, l);
        this.context = v === "context";
      } else if (k === "codecs") {
        for (const c of v!.split(",")) {
          if (!NON_CORE.has(c)) this.fail("AON_E_UNKNOWN_CODEC", `unknown codec ${excerpt(c, 32)}`, l);
          this.declared.add(c);
        }
      } else if (k === "registry") {
        if (!/^[A-Za-z0-9._:-]{1,64}$/.test(v!)) this.fail("AON_E_SYNTAX_HEADER", "invalid registry id", l);
        id = v;
      } else if (k === "rhash") {
        if (!/^[0-9a-f]{16}$/.test(v!)) this.fail("AON_E_SYNTAX_HEADER", "rhash must be 16 lowercase hex chars", l);
        rhash = v;
      } else {
        if (v !== "comma" && v !== "tab") this.fail("AON_E_SYNTAX_HEADER", "delim must be comma or tab", l);
        this.delim = v === "tab" ? "\t" : ",";
      }
    }
    this.i++;
    if (this.context) {
      if (!this.registry)
        this.fail("AON_E_REGISTRY_REQUIRED", "context-profile document: decode it with decodeContext() and the matching registry", l);
      if (!id || !rhash) this.fail("AON_E_SYNTAX_HEADER", "context profile requires registry= and rhash=", l);
      this.headerRegistry = { id, rhash };
      if (id !== this.registry.id || rhash !== this.registry.hash)
        this.fail("AON_E_REGISTRY_MISMATCH", "document is pinned to a different registry snapshot", l);
    }
  }

  requireCodec(name: string, line: Line): void {
    if (!this.declared.has(name))
      this.fail("AON_E_UNKNOWN_CODEC", `codec/feature "${name}" used but not declared in the @aon header (codecs=${name})`, line);
  }

  defineNamespace(prefix: string, ids: readonly string[], line: Line): void {
    if (this.namespaces.has(prefix)) this.fail("AON_E_ALIAS_REDEFINED", `alias namespace ${prefix} defined twice`, line);
    if (this.namespaces.size >= this.limits.maxAliasNamespaces)
      this.fail("AON_E_LIMIT_ARRAY_LENGTH", `more than maxAliasNamespaces ${this.limits.maxAliasNamespaces} alias namespaces`, line);
    this.namespaces.set(prefix, ids);
  }

  refsBlocks(): void {
    for (;;) {
      const l = this.peek();
      if (!l || !l.text.startsWith("@refs ")) return;
      const m = /^@refs ([A-Z]{1,3})\((\d{1,16})\)(?: ([a-z0-9]+))?$/.exec(l.text);
      if (!m || l.depth !== 0) this.fail("AON_E_SYNTAX_HEADER", "expected `@refs P(N) type`", l);
      const n = this.count(m[2]!, l);
      this.i++;
      const ids: string[] = [];
      for (let k = 1; k <= n; k++) {
        const row = this.peek();
        if (!row || row.depth !== 0) this.fail("AON_E_COUNT_MISMATCH", `@refs ${m[1]} declares ${n} rows, found ${k - 1}`, row ?? l);
        const cells = this.cells(row.text, row);
        if (cells.length !== 2 || cells[0] !== `${m[1]}${k}`)
          this.fail("AON_E_CODEC_INVALID", `legend row must be ${m[1]}${k},<value>`, row);
        const v = this.typed(cells[1]!, m[3], row);
        if (typeof v !== "string") this.fail("AON_E_TYPE", "legend values must be strings", row);
        ids.push(v);
        this.i++;
      }
      this.defineNamespace(m[1]!, ids, l);
    }
  }

  count(digits: string, line: Line): number {
    if (digits.length > 16) this.fail("AON_E_LIMIT_ARRAY_LENGTH", "declared count too large", line);
    const n = Number(digits);
    if (n > this.limits.maxArrayLength)
      this.fail("AON_E_LIMIT_ARRAY_LENGTH", `declared count ${n} exceeds maxArrayLength ${this.limits.maxArrayLength}`, line);
    return n;
  }
  /** Counts a generated value against maxExpandedLength and returns it (T1: `fmt`/`prefix`/constant bombs). */
  expand<T>(v: T, line: Line | number): T {
    if (typeof v === "string") {
      this.expanded += v.length;
      if (this.expanded > this.limits.maxExpandedLength)
        this.fail(
          "AON_E_LIMIT_TOTAL_VALUES",
          `codecs, prefixes and references expand beyond maxExpandedLength ${this.limits.maxExpandedLength} characters`,
          line,
        );
    }
    return v;
  }
  addValues(n: number, line: Line): void {
    this.totalValues += n;
    if (this.totalValues > this.limits.maxTotalValues)
      this.fail("AON_E_LIMIT_TOTAL_VALUES", `document expands beyond maxTotalValues ${this.limits.maxTotalValues}`, line);
  }

  // ── scalars & cells ──
  scalar(s: string, line: Line, pos: "value" | "cell" | "item"): AONValue {
    if (s.length > this.limits.maxStringLength) this.fail("AON_E_LIMIT_STRING_LENGTH", "string too long", line);
    if (s === "null") return null;
    if (s === "true") return true;
    if (s === "false") return false;
    if (NUMBER_RE.test(s)) return s === "-0" ? -0 : Number(s);
    if (s.startsWith('"')) {
      try {
        const v = JSON.parse(s) as unknown;
        if (typeof v !== "string") throw new Error();
        return v;
      } catch {
        return this.fail("AON_E_SYNTAX_VALUE", `invalid quoted string ${excerpt(s, 40)}`, line);
      }
    }
    if (s.startsWith("[") || s.startsWith("{")) {
      if (pos !== "cell") this.fail("AON_E_SYNTAX_VALUE", "a value starting with [ or { must be quoted (or use @json)", line);
      return parseStrictJSON(s, this.limits.maxDepth, line.no, this.limits.maxKeyLength);
    }
    if (s.startsWith("%")) return this.literal(s, line);
    if (s.startsWith("@")) this.fail("AON_E_UNKNOWN_DIRECTIVE", `unknown keyword ${excerpt(s, 24)}`, line);
    if (s === "~") this.fail("AON_E_SYNTAX_VALUE", "`~` (absent) is only valid as a table cell", line);
    return s;
  }

  /** Typed literals. In 0.1 the JSON-model library returns non-f64 literals as validated strings. */
  literal(s: string, line: Line): AONValue {
    const m = /^%(uuid|dec|big|f64|dt|date|dur|bin)\(([^)]*)\)$/.exec(s);
    if (!m) this.fail("AON_E_TYPE", `invalid typed literal ${excerpt(s, 40)}`, line);
    const [, tag, p] = m as unknown as [string, string, string];
    const ok =
      (tag === "uuid" && UUID_RE.test(p)) ||
      (tag === "dec" && DEC_LIT.test(p)) ||
      (tag === "big" && INT_LIT.test(p)) ||
      (tag === "f64" && (p === "NaN" || p === "Inf" || p === "-Inf")) ||
      (tag === "dt" && DATETIME_LIT.test(p)) ||
      (tag === "date" && DATE_LIT.test(p)) ||
      (tag === "dur" && DURATION_LIT.test(p)) ||
      (tag === "bin" && B64U_LIT.test(p));
    if (!ok) this.fail("AON_E_TYPE", `invalid %${tag} payload ${excerpt(p, 40)}`, line);
    if (tag === "f64") return p === "NaN" ? NaN : p === "Inf" ? Infinity : -Infinity;
    return p;
  }

  cells(s: string, line: Line): string[] {
    const out: string[] = [];
    const d = this.delim;
    let i = 0;
    for (;;) {
      const c = s[i];
      let end: number;
      if (c === '"') {
        let j = i + 1;
        while (j < s.length && s[j] !== '"') j += s[j] === "\\" ? 2 : 1;
        if (j >= s.length) this.fail("AON_E_SYNTAX_VALUE", "unterminated quoted cell", line);
        end = j + 1;
      } else if (c === "[" || c === "{") {
        const len = scanJSONValue(s, i);
        if (len < 0) this.fail("AON_E_SYNTAX_VALUE", "unbalanced JSON cell", line);
        end = i + len;
      } else {
        const j = s.indexOf(d, i);
        end = j < 0 ? s.length : j;
      }
      out.push(s.slice(i, end));
      if (end === s.length) return out;
      if (s[end] !== d) this.fail("AON_E_SYNTAX_VALUE", "unexpected characters after cell", line);
      i = end + 1;
    }
  }

  typed(c: string, type: string | undefined, line: Line): AONValue {
    if (!type || type === "string" || c === "null" || c.startsWith('"')) return this.scalar(c, line, "cell");
    switch (type) {
      case "uuid":
        if (!UUID_RE.test(c)) this.fail("AON_E_TYPE", `not a canonical lowercase uuid: ${excerpt(c, 40)}`, line);
        return c;
      case "decimal":
        if (!DEC_LIT.test(c)) this.fail("AON_E_TYPE", `not a decimal: ${excerpt(c, 40)}`, line);
        return c;
      case "int":
      case "bigint":
        if (!INT_LIT.test(c)) this.fail("AON_E_TYPE", `not an integer: ${excerpt(c, 40)}`, line);
        return type === "int" ? Number(c) : c;
      case "float":
        if (!NUMBER_RE.test(c)) this.fail("AON_E_TYPE", `not a number: ${excerpt(c, 40)}`, line);
        return c === "-0" ? -0 : Number(c);
      case "f64":
        if (c === "NaN") return NaN;
        if (c === "Inf") return Infinity;
        if (c === "-Inf") return -Infinity;
        if (!NUMBER_RE.test(c)) this.fail("AON_E_TYPE", `not an f64: ${excerpt(c, 40)}`, line);
        return c === "-0" ? -0 : Number(c);
      case "bool":
        if (c !== "true" && c !== "false") this.fail("AON_E_TYPE", "not a bool", line);
        return c === "true";
      case "datetime":
        if (!DATETIME_LIT.test(c)) this.fail("AON_E_TYPE", `not an RFC 3339 datetime: ${excerpt(c, 40)}`, line);
        return c;
      case "date":
        if (!DATE_LIT.test(c)) this.fail("AON_E_TYPE", "not a date", line);
        return c;
      case "duration":
        if (!DURATION_LIT.test(c)) this.fail("AON_E_TYPE", "not an ISO 8601 duration", line);
        return c;
      case "binary":
        if (!B64U_LIT.test(c)) this.fail("AON_E_TYPE", "not base64url", line);
        return c;
      case "uuid58": {
        const u = uuidFromBase58(c);
        if (!u) this.fail("AON_E_TYPE", `invalid base58 uuid ${excerpt(c, 40)}`, line);
        return u;
      }
      case "hex64": {
        const h = base64UrlToHex(c);
        if (h === null || !B64U_LIT.test(c)) this.fail("AON_E_TYPE", "invalid base64url", line);
        return h;
      }
      default:
        return this.fail("AON_E_TYPE", `unknown type ${excerpt(type, 24)}`, line);
    }
  }

  splitTop(s: string, sep: string): string[] {
    const out: string[] = [];
    let depth = 0;
    let q = false;
    let cur = "";
    for (let i = 0; i < s.length; i++) {
      const c = s[i]!;
      if (q) {
        cur += c;
        if (c === "\\") cur += s[++i] ?? "";
        else if (c === '"') q = false;
        continue;
      }
      if (c === '"') q = true;
      else if (c === "(" || c === "{" || c === "[") depth++;
      else if (c === ")" || c === "}" || c === "]") depth--;
      if (c === sep && depth === 0) {
        out.push(cur);
        cur = "";
      } else cur += c;
    }
    out.push(cur);
    return out;
  }

  // ── tables ──
  spec(raw: string, n: number, line: Line): Spec {
    let m = /^@:([A-Z]{1,3})(=rows)?$/.exec(raw);
    if (m) {
      if (m[2]) this.requireCodec("rows", line);
      return { kind: "label", prefix: m[1]!, implicit: !!m[2] };
    }
    m = /^(.+)@:([A-Z]{1,3})$/.exec(raw);
    if (m) return { kind: "labelfield", key: this.key(m[1]!, line), prefix: m[2]! };
    let key: string;
    let rest: string;
    let keyed = false;
    if (raw.startsWith("@key")) {
      keyed = true;
      key = "@key";
      rest = raw.slice(4);
    } else if (raw.startsWith('"')) {
      let end = 1;
      while (end < raw.length && raw[end] !== '"') end += raw[end] === "\\" ? 2 : 1;
      key = this.key(raw.slice(0, end + 1), line);
      rest = raw.slice(end + 1);
    } else {
      const km = /^([A-Za-z_][A-Za-z0-9_.-]*)(.*)$/.exec(raw);
      if (!km) this.fail("AON_E_SYNTAX_HEADER", `invalid column spec ${excerpt(raw, 40)}`, line);
      key = this.checkKey(km[1]!, line);
      rest = km[2]!;
    }
    const tm0 = /^\[\]\{(.*)\}$/.exec(rest);
    if (tm0) {
      // Sub-table column (ADR-015): fields are typed leaves, plain groups or nested sub-tables. No codecs inside.
      const sub = this.splitTop(tm0[1]!, ",").map((x) => this.spec(x, n, line));
      const check = (list: Spec[]): void => {
        for (const c of list) {
          if (c.kind === "gen") this.fail("AON_E_SYNTAX_HEADER", "value codecs are not allowed inside a sub-table", line);
          if (c.kind === "label" || c.kind === "labelfield" || c.kind === "ref")
            this.fail("AON_E_SYNTAX_HEADER", "labels and references are not allowed inside a sub-table", line);
          if (c.kind === "cell" && (c.keyed || c.pre !== undefined))
            this.fail("AON_E_SYNTAX_HEADER", "@key and prefix= are not allowed inside a sub-table", line);
          if (c.kind === "group") check(c.sub);
        }
      };
      check(sub);
      if (sub.length === 0) this.fail("AON_E_SYNTAX_HEADER", "a sub-table needs at least one field", line);
      return { kind: "subtable", key, sub };
    }
    const gm = /^\{(.*)\}$/.exec(rest);
    if (gm) {
      // Column group (ADR-014): sub-specs are leaves (with optional type/codec/prefix) or nested groups.
      const sub = this.splitTop(gm[1]!, ",").map((x) => this.spec(x, n, line));
      for (const c of sub)
        if (c.kind !== "cell" && c.kind !== "gen" && c.kind !== "group" && c.kind !== "subtable")
          this.fail("AON_E_SYNTAX_HEADER", "labels and references are not allowed inside a column group", line);
        else if (c.kind === "cell" && c.keyed) this.fail("AON_E_SYNTAX_HEADER", "@key is not allowed inside a column group", line);
      if (sub.length === 0) this.fail("AON_E_SYNTAX_HEADER", "a column group needs at least one field", line);
      return { kind: "group", key, sub };
    }
    let pre: string | undefined;
    const pm = /^(.*?) prefix=("(?:[^"\\]|\\.)*")$/.exec(rest);
    if (pm) {
      rest = pm[1]!;
      pre = this.quoted(pm[2]!, "AON_E_SYNTAX_HEADER", "prefix", line);
    }
    let type: string | undefined;
    let dict: AONValue[] | undefined;
    const dm = /^:dict\((.*)\)$/.exec(rest);
    if (dm) {
      this.requireCodec("dict", line);
      const entries = this.splitTop(dm[1]!, ",");
      if (entries.length > this.limits.maxDictEntries)
        this.fail("AON_E_LIMIT_ARRAY_LENGTH", `dictionary has more than maxDictEntries ${this.limits.maxDictEntries} entries`, line);
      dict = entries.map((x) => this.scalar(x, line, "cell"));
      return { kind: "cell", key, type: "dict", dict };
    }
    const tm = /^:([a-z0-9]+)(?:\(([A-Z]{1,3})\))?(.*)$/.exec(rest);
    if (tm) {
      type = tm[1];
      rest = tm[3]!;
      if (type === "ref") {
        if (!tm[2] || rest) this.fail("AON_E_SYNTAX_HEADER", "expected ref(P)", line);
        return { kind: "ref", key, prefix: tm[2] };
      }
      if (type === "uuid58" || type === "hex64") this.requireCodec(type, line);
    }
    if (rest.startsWith("=")) return { kind: "gen", key, gen: this.codec(rest.slice(1), type, n, line) };
    if (rest !== "") this.fail("AON_E_SYNTAX_HEADER", `invalid column spec ${excerpt(raw, 40)}`, line);
    return {
      kind: "cell",
      key,
      ...(type ? { type } : {}),
      ...(pre !== undefined ? { pre } : {}),
      ...(keyed ? { keyed: true as const } : {}),
    };
  }

  codec(body: string, type: string | undefined, n: number, line: Line): (i: number) => AONValue {
    const call = /^(seq|cycle|fmt|delta|rle|sparse)\((.*)\)$/.exec(body);
    const invalid = (msg: string): never => this.fail("AON_E_CODEC_INVALID", msg, line);
    const seqFn = (args: string[]): ((i: number) => number) => {
      if (args.length < 2 || args.length > 3 || !args.every((a) => INT_LIT.test(a))) invalid("seq(a,d[,k]) needs integer arguments");
      const [a, d, k = 1] = args.map(Number) as [number, number, number?];
      if (k < 1) invalid("seq repeat k must be ≥ 1");
      const last = n > 0 ? a + Math.floor((n - 1) / k!) * d : a;
      if (!Number.isSafeInteger(a) || !Number.isSafeInteger(last) || (type === "int" && !Number.isSafeInteger(last)))
        invalid("seq overflows the safe integer range");
      return (i) => a + Math.floor(i / k!) * d;
    };
    if (!call) {
      const v = this.typed(body, type, line);
      return () => v;
    }
    const [, fn, inner] = call as unknown as [string, string, string];
    if (fn === "seq" && type === "datetime") {
      const [start, step, k] = this.splitTop(inner, ",");
      if (
        !start ||
        !step ||
        !(ISO_MS_RE.test(start) || /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(start)) ||
        !/^-?\d+(ms|s)$/.test(step)
      )
        invalid("datetime seq(t0,step[,k])");
      const withMs = ISO_MS_RE.test(start!);
      const stepMs = step!.endsWith("ms") ? Number(step!.slice(0, -2)) : Number(step!.slice(0, -1)) * 1000;
      const f = seqFn([String(Date.parse(start!)), String(stepMs), ...(k ? [k] : [])]);
      return (i) => isoFromMs(f(i), withMs);
    }
    if (fn === "seq") return seqFn(this.splitTop(inner, ","));
    if (fn === "cycle") {
      const vals = this.splitTop(inner, ",").map((x) => this.typed(x, type, line));
      if (vals.length < 1) invalid("cycle needs values");
      return (i) => vals[i % vals.length]!;
    }
    if (fn === "fmt") {
      const [tpl, sq] = this.splitTop(inner, ",");
      if (!tpl?.startsWith('"') || !sq) invalid('fmt("template",seq(a,d[,k]))');
      const t = this.quoted(tpl!, "AON_E_CODEC_INVALID", "fmt template", line);
      const holes = t.match(/\{(:0\d{1,2})?\}/g);
      if (!holes || holes.length !== 1) invalid("fmt template needs exactly one {} placeholder");
      const sm = /^seq\((.*)\)$/.exec(sq!);
      if (!sm) invalid("fmt second argument must be seq(...)");
      const f = seqFn(this.splitTop(sm![1]!, ","));
      const pad = /\{:0(\d+)\}/.exec(t);
      return (i) => t.replace(/\{(:0\d+)?\}/, pad ? String(f(i)).padStart(Number(pad[1]), "0") : String(f(i)));
    }
    if (fn === "delta") {
      this.requireCodec("delta", line);
      const [first, ds, q] = this.splitTop(inner, ";");
      const deltas = ds ? ds.split(",") : [];
      if (deltas.length !== Math.max(0, n - 1)) invalid(`delta needs exactly ${Math.max(0, n - 1)} deltas, found ${deltas.length}`);
      if (!deltas.every((x) => INT_LIT.test(x))) invalid("delta values must be integers");
      if (type === "decimal") {
        if (!first || !DEC_LIT.test(first) || !q || !/^0\.0*1$/.test(q)) invalid("decimal delta(first;d…;0.0…1)");
        const scale = q!.split(".")[1]!.length;
        if ((first!.split(".")[1] ?? "").length !== scale) invalid("delta first value scale must match q");
        let cur = BigInt(first!.replace(".", ""));
        const vals = [cur, ...deltas.map((x) => (cur += BigInt(x)))];
        const fmtDec = (v: bigint) => {
          const neg = v < 0n;
          const s = (neg ? -v : v).toString().padStart(scale + 1, "0");
          return (neg ? "-" : "") + s.slice(0, -scale) + "." + s.slice(-scale);
        };
        return (i) => fmtDec(vals[i]!);
      }
      if (!first || !INT_LIT.test(first) || q !== "1") invalid("integer delta(first;d…;1)");
      let cur = Number(first);
      const vals = [cur, ...deltas.map((x) => (cur += Number(x)))];
      if (!vals.every(Number.isSafeInteger)) invalid("delta overflows the safe integer range");
      return (i) => vals[i]!;
    }
    if (fn === "rle") {
      this.requireCodec("rle", line);
      const runs = this.splitTop(inner, ",").map((r) => {
        const star = r.lastIndexOf("*");
        if (star < 1 || !INT_LIT.test(r.slice(star + 1))) invalid("rle run must be value*count");
        return { v: this.typed(r.slice(0, star), type, line), c: Number(r.slice(star + 1)) };
      });
      if (runs.reduce((a, r) => a + r.c, 0) !== n) invalid(`rle counts must sum to ${n}`);
      const ends: number[] = [];
      runs.reduce((a, r) => (ends.push(a + r.c), a + r.c), 0);
      return (i) => {
        let lo = 0;
        let hi = ends.length - 1;
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          if (ends[mid]! > i) hi = mid;
          else lo = mid + 1;
        }
        return runs[lo]!.v;
      };
    }
    // sparse(default;i:v,…)
    this.requireCodec("sparse", line);
    const semi = inner.indexOf(";");
    if (semi < 0) invalid("sparse(default;i:v,…)");
    const dflt = this.typed(inner.slice(0, semi), type, line);
    const map = new Map<number, AONValue>();
    let last = -1;
    const entries = inner.slice(semi + 1);
    if (entries)
      for (const e of this.splitTop(entries, ",")) {
        const c = e.indexOf(":");
        const idx = Number(e.slice(0, c));
        if (c < 1 || !INT_LIT.test(e.slice(0, c)) || idx <= last || idx >= n) invalid("sparse indices must be increasing and < N");
        last = idx;
        map.set(idx, this.typed(e.slice(c + 1), type, line));
      }
    return (i) => (map.has(i) ? map.get(i)! : dflt);
  }

  /** A JSON string literal from the header; malformed input is an AONError, never a native SyntaxError. */
  quoted(raw: string, code: AONErrorCode, what: string, line: Line | number): string {
    try {
      const v = JSON.parse(raw) as unknown;
      if (typeof v === "string") return v;
    } catch {
      // fall through
    }
    return this.fail(code, `invalid ${what} string ${excerpt(raw, 40)}`, line);
  }

  key(raw: string, line: Line): string {
    if (raw.startsWith('"')) {
      let k: unknown;
      try {
        k = JSON.parse(raw);
      } catch {
        // reported below
      }
      if (typeof k !== "string") return this.fail("AON_E_SYNTAX_HEADER", `invalid quoted key ${excerpt(raw, 40)}`, line);
      return this.checkKey(k, line);
    }
    if (!/^[A-Za-z_][A-Za-z0-9_.-]*$/.test(raw)) this.fail("AON_E_SYNTAX_HEADER", `invalid key ${excerpt(raw, 40)}`, line);
    return this.checkKey(raw, line);
  }
  checkKey(k: string, line: Line | number): string {
    if (k.length > this.limits.maxKeyLength)
      this.fail("AON_E_LIMIT_STRING_LENGTH", `key longer than maxKeyLength ${this.limits.maxKeyLength}`, line);
    return k;
  }

  table(head: string, rowDepth: number, line: Line): AONValue {
    const m = /^@table\((\d+)\)(?: (.*))?$/.exec(head);
    if (!m) this.fail("AON_E_SYNTAX_HEADER", "expected `@table(N) spec,…`", line);
    const n = this.count(m[1]!, line);
    if (m[2] && headerFieldCount(m[2]) > this.limits.maxHeaderFieldSpecs)
      this.fail(
        "AON_E_LIMIT_ARRAY_LENGTH",
        `table header has more than maxHeaderFieldSpecs ${this.limits.maxHeaderFieldSpecs} fields`,
        line,
      );
    const specs = m[2] ? this.splitTop(m[2], ",").map((s) => this.spec(s, n, line)) : [];
    const keyedGen = specs[0]?.kind === "gen" && /^@key(?![A-Za-z0-9_.-])/.test(m[2]!) ? specs[0] : undefined;
    const keyed = (specs[0]?.kind === "cell" && specs[0].keyed) || keyedGen !== undefined;
    specs.forEach((s, idx) => {
      if ((s.kind === "label" || (s.kind === "cell" && s.keyed)) && idx !== 0)
        this.fail("AON_E_SYNTAX_HEADER", "@: label and @key must be the first spec", line);
    });
    this.addValues(n * Math.max(1, specs.length), line);
    const cellCount = countCells(specs);
    const rows: Record<string, unknown>[] = [];
    const rowKeys: string[] = [];
    const idxKeyedGen = keyedGen;
    for (let i = 0; i < n; i++) {
      let cells: string[] = [];
      let rowLine = line;
      if (cellCount > 0) {
        const l = this.peek();
        if (!l || l.depth !== rowDepth) this.fail("AON_E_COUNT_MISMATCH", `table declares ${n} rows, found ${i}`, l ?? line);
        rowLine = l;
        this.i++;
        cells = this.cells(l.text, l);
        if (cells.length !== cellCount) this.fail("AON_E_SYNTAX_CELL_COUNT", `row has ${cells.length} cells, header needs ${cellCount}`, l);
      }
      const o: Record<string, unknown> = {};
      const cur = { i: 0 };
      for (const s of specs) {
        if (s.kind === "label") {
          if (!s.implicit && cells[cur.i++] !== `${s.prefix}${i + 1}`)
            this.fail("AON_E_CODEC_INVALID", `label must be ${s.prefix}${i + 1}`, rowLine);
          continue;
        }
        if (s.kind === "gen") {
          if (idxKeyedGen === s) rowKeys.push(String(this.expand(s.gen(i), rowLine)));
          else defineProp(o, s.key, this.expand(s.gen(i), rowLine));
          continue;
        }
        if (s.kind === "group") {
          defineProp(o, s.key, this.group(s.sub, cells, cur, i, rowLine));
          continue;
        }
        if (s.kind === "subtable") {
          const c = cells[cur.i++]!;
          if (c === "~") continue;
          defineProp(o, s.key, c === "null" ? null : this.subtable(s.sub, c, rowLine, 1));
          continue;
        }
        const c = cells[cur.i++]!;
        if (s.kind === "labelfield") {
          if (c !== `${s.prefix}${i + 1}`) this.fail("AON_E_CODEC_INVALID", `label must be ${s.prefix}${i + 1}`, rowLine);
          const ids = this.contextIds(s.prefix, rowLine);
          if (ids[i] === undefined) this.fail("AON_E_ALIAS_UNDEFINED", `registry has no ${c}`, rowLine);
          defineProp(o, s.key, this.expand(ids[i], rowLine));
          continue;
        }
        if (c === "~") continue;
        if (s.kind === "ref") {
          if (c === "null") defineProp(o, s.key, null);
          else {
            if (!ALIAS_RE.test(c)) this.fail("AON_E_TYPE", `expected an alias like ${s.prefix}1, got ${excerpt(c, 24)}`, rowLine);
            this.pending.push({ target: o, key: s.key, alias: c, line: rowLine.no });
            defineProp(o, s.key, null);
          }
          continue;
        }
        if (s.type === "dict") {
          if (!INT_LIT.test(c) || Number(c) >= s.dict!.length)
            this.fail("AON_E_TYPE", "dict cell must be an index into the dictionary", rowLine);
          defineProp(o, s.key, this.expand(s.dict![Number(c)], rowLine));
          continue;
        }
        if (s.keyed) {
          const k = s.type ? this.typed(c, s.type, rowLine) : c.startsWith('"') ? this.scalar(c, rowLine, "cell") : c;
          rowKeys.push(this.expand(s.pre ?? "", rowLine) + (typeof k === "string" ? k : c));
          continue;
        }
        if (s.pre !== undefined) {
          const rest = this.scalar(c, rowLine, "cell");
          if (typeof rest !== "string") this.fail("AON_E_TYPE", "prefix column cells must be strings", rowLine);
          defineProp(o, s.key, this.expand(s.pre, rowLine) + rest);
          continue;
        }
        defineProp(o, s.key, this.typed(c, s.type, rowLine));
      }
      rows.push(o);
    }
    const label = specs[0]?.kind === "label" ? specs[0] : undefined;
    if (label) {
      const idSpec =
        specs.find((s) => s.kind === "cell" && s.type === "uuid" && s.key === "id") ??
        specs.find((s) => s.kind === "cell" && s.type === "uuid");
      if (!idSpec || idSpec.kind !== "cell") this.fail("AON_E_CODEC_INVALID", "a label column needs a uuid-typed id column", line);
      this.defineNamespace(
        label.prefix,
        rows.map((r) => r[idSpec.key] as string),
        line,
      );
    }
    const lf = specs.find((s): s is Extract<Spec, { kind: "labelfield" }> => s.kind === "labelfield");
    if (lf) this.defineNamespace(lf.prefix, this.contextIds(lf.prefix, line).slice(0, n), line);
    if (keyed) {
      const obj: Record<string, unknown> = {};
      rows.forEach((r, i) => {
        const k = this.checkKey(rowKeys[i]!, line);
        if (Object.prototype.hasOwnProperty.call(obj, k)) this.fail("AON_E_DUPLICATE_KEY", `duplicate @key ${excerpt(k, 40)}`, line);
        defineProp(obj, k, r);
      });
      return obj as AONObject;
    }
    return rows as AONObject[];
  }

  /** Builds one row's object for a (possibly nested) column group, consuming its cells in order. */
  group(sub: Spec[], cells: string[], cur: { i: number }, row: number, line: Line): Record<string, unknown> {
    const g: Record<string, unknown> = {};
    for (const s of sub) {
      if (s.kind === "gen") {
        defineProp(g, s.key, this.expand(s.gen(row), line));
        continue;
      }
      if (s.kind === "group") {
        defineProp(g, s.key, this.group(s.sub, cells, cur, row, line));
        continue;
      }
      if (s.kind === "subtable") {
        // ADR-016: a sub-table inside a column group takes one cell
        const c = cells[cur.i++]!;
        if (c === "~") continue;
        defineProp(g, s.key, c === "null" ? null : this.subtable(s.sub, c, line, 1));
        continue;
      }
      if (s.kind !== "cell") this.fail("AON_E_SYNTAX_HEADER", "invalid field inside a column group", line);
      const c = cells[cur.i++]!;
      if (c === "~") continue;
      if (s.type === "dict") {
        if (!INT_LIT.test(c) || Number(c) >= s.dict!.length)
          this.fail("AON_E_TYPE", "dict cell must be an index into the dictionary", line);
        defineProp(g, s.key, s.dict![Number(c)]);
        continue;
      }
      if (s.pre !== undefined) {
        const rest = this.scalar(c, line, "cell");
        if (typeof rest !== "string") this.fail("AON_E_TYPE", "prefix column cells must be strings", line);
        defineProp(g, s.key, this.expand(s.pre, line) + rest);
        continue;
      }
      defineProp(g, s.key, this.typed(c, s.type, line));
    }
    return g;
  }

  /** Splits on `sep` outside quoted strings and outside [ ] / { } nesting (sub-table rows and cells). */
  splitSub(s: string, sep: string, line: Line): string[] {
    const out: string[] = [];
    let depth = 0;
    let start = 0;
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (c === '"') {
        i++;
        while (i < s.length && s[i] !== '"') i += s[i] === "\\" ? 2 : 1;
        if (i >= s.length) this.fail("AON_E_SYNTAX_VALUE", "unterminated quoted string in sub-table", line);
      } else if (c === "[" || c === "{") depth++;
      else if (c === "]" || c === "}") depth--;
      else if (c === sep && depth === 0) {
        out.push(s.slice(start, i));
        start = i + 1;
      }
    }
    out.push(s.slice(start));
    return out;
  }

  /** Decodes one sub-table cell `[a,b|c,d]` (ADR-015). */
  subtable(sub: Spec[], c: string, line: Line, depth: number): AONValue[] {
    if (depth > MAX_SUB_DEPTH) this.fail("AON_E_LIMIT_DEPTH", `sub-tables nested deeper than ${MAX_SUB_DEPTH}`, line);
    if (!c.startsWith("[") || !c.endsWith("]")) this.fail("AON_E_TYPE", "a sub-table cell must be [..], [], null or ~", line);
    const inner = c.slice(1, -1);
    if (inner === "") return [];
    const rows = this.splitSub(inner, "|", line);
    this.addValues(rows.length * Math.max(1, sub.length), line);
    const need = countCells(sub);
    return rows.map((r) => {
      const cells = this.splitSub(r, ",", line);
      if (cells.length !== need)
        this.fail("AON_E_SYNTAX_CELL_COUNT", `sub-table row has ${cells.length} cells, header needs ${need}`, line);
      const o: Record<string, unknown> = {};
      const cur = { i: 0 };
      for (const s of sub) {
        if (s.kind === "group") {
          defineProp(o, s.key, this.group(s.sub, cells, cur, 0, line));
          continue;
        }
        const cell = cells[cur.i++]!;
        if (cell === "~") continue;
        if (s.kind === "subtable") {
          defineProp(o, s.key, cell === "null" ? null : this.subtable(s.sub, cell, line, depth + 1));
          continue;
        }
        if (s.kind !== "cell") this.fail("AON_E_SYNTAX_HEADER", "invalid field inside a sub-table", line);
        defineProp(o, s.key, this.typed(cell, s.type, line));
      }
      return o as AONObject;
    });
  }

  contextIds(prefix: string, line: Line): readonly string[] {
    if (!this.context || !this.registry) this.fail("AON_E_REGISTRY_REQUIRED", "label field columns need a context registry", line);
    const ids = this.registry.namespaces[prefix];
    if (!ids) this.fail("AON_E_ALIAS_UNDEFINED", `registry has no namespace ${prefix}`, line);
    return ids;
  }

  // ── lists, objects, values ──
  list(head: string, d: number, line: Line): AONValue[] {
    const m = /^@list\((\d+)\)(?: (.*))?$/.exec(head);
    if (!m) this.fail("AON_E_SYNTAX_HEADER", "expected `@list(N)`", line);
    const n = this.count(m[1]!, line);
    this.addValues(n, line);
    if (m[2] !== undefined) {
      const cells = this.cells(m[2], line);
      if (cells.length !== n) this.fail("AON_E_COUNT_MISMATCH", `inline list declares ${n} items, found ${cells.length}`, line);
      return cells.map((c) => this.scalar(c, line, "cell"));
    }
    const out: AONValue[] = [];
    for (let k = 0; k < n; k++) {
      const l = this.peek();
      if (!l || l.depth !== d + 1 || !l.text.startsWith("- "))
        this.fail("AON_E_COUNT_MISMATCH", `list declares ${n} items, found ${k}`, l ?? line);
      out.push(this.item(l));
    }
    return out;
  }

  item(l: Line): AONValue {
    const t = l.text.slice(2);
    const D = l.depth;
    if (t.startsWith("@table(")) {
      this.i++;
      return this.table(t, D + 1, l);
    }
    if (t.startsWith("@list(")) {
      this.i++;
      return this.list(t, D, l);
    }
    if (t === "{}") {
      this.i++;
      return {};
    }
    if (KEYENTRY_RE.test(t)) {
      this.lines[this.i] = { depth: D + 1, text: t, no: l.no };
      return this.object(D + 1);
    }
    this.i++;
    return this.scalar(t, l, "item");
  }

  object(d: number): AONObject {
    const o: Record<string, unknown> = {};
    for (;;) {
      const l = this.peek();
      if (!l || l.depth < d) break;
      if (l.depth > d) this.fail("AON_E_SYNTAX_INDENT", "unexpected indentation", l);
      if (l.text.startsWith("- ")) break;
      const m = KEYENTRY_RE.exec(l.text);
      if (!m) this.fail("AON_E_SYNTAX_VALUE", `expected \`key: value\`, got ${excerpt(l.text, 40)}`, l);
      const k = this.key(m[1]!, l);
      const rest = l.text.slice(m[0].length);
      if (Object.prototype.hasOwnProperty.call(o, k)) this.fail("AON_E_DUPLICATE_KEY", `duplicate key ${excerpt(k, 40)}`, l);
      this.i++;
      defineProp(o, k, this.value(rest, d, l));
    }
    return o as AONObject;
  }

  value(rest: string, d: number, l: Line): AONValue {
    if (rest === "") {
      const next = this.peek();
      if (!next || next.depth !== d + 1)
        this.fail("AON_E_SYNTAX_VALUE", "`key:` must be followed by a nested object (use `{}` for empty)", l);
      return this.object(d + 1);
    }
    if (rest === "{}") return {};
    if (rest.startsWith("@table(")) return this.table(rest, d, l);
    if (rest.startsWith("@list(")) return this.list(rest, d, l);
    if (rest.startsWith("@json ")) return parseStrictJSON(rest.slice(6), this.limits.maxDepth, l.no, this.limits.maxKeyLength);
    return this.scalar(rest, l, "value");
  }

  document(): AONValue {
    this.header();
    this.refsBlocks();
    const f = this.peek();
    let v: AONValue;
    if (!f) v = {};
    else if (f.depth !== 0) this.fail("AON_E_SYNTAX_INDENT", "document must start at depth 0", f);
    else if (f.text.startsWith("@value ")) {
      this.i++;
      const rest = f.text.slice(7);
      v = rest === "{}" ? {} : this.scalar(rest, f, "value");
    } else if (f.text.startsWith("@json ")) {
      this.i++;
      v = parseStrictJSON(f.text.slice(6), this.limits.maxDepth, f.no, this.limits.maxKeyLength);
    } else if (f.text.startsWith("@table(")) {
      this.i++;
      v = this.table(f.text, 0, f);
    } else if (f.text.startsWith("@list(")) {
      this.i++;
      v = this.list(f.text, -1, f);
    } else v = this.object(0);
    if (this.i < this.lines.length) this.fail("AON_E_SYNTAX_VALUE", "unexpected content after the document", this.peek());
    for (const p of this.pending) {
      const m = ALIAS_RE.exec(p.alias)!;
      const ids = this.namespaces.get(m[1]!);
      const id = ids?.[Number(m[2]) - 1];
      if (id === undefined) this.fail("AON_E_ALIAS_UNDEFINED", `alias ${p.alias} is not defined`, p.line);
      defineProp(p.target, p.key, this.expand(id, p.line));
    }
    return v!;
  }
}

/** Decodes a self-contained AON Text document. Context-profile documents are rejected (use decodeContext). */
export function decode(text: string, options: DecodeOptions = {}): AONValue {
  return new Decoder(text, resolveLimits(options.limits)).document();
}

/**
 * Decodes a context-profile document with its registry. The registry must match the header (id + rhash),
 * be internally consistent, and belong to the caller's scope (tenant, and session if the registry has one).
 */
export function decodeContext(text: string, options: ContextDecodeOptions): AONValue {
  const { registry, scope } = options;
  if (!registry || !scope?.tenant) throw new AONError("AON_E_REGISTRY_REQUIRED", "decodeContext needs { registry, scope }");
  if (!verifyRegistry(registry)) throw new AONError("AON_E_REGISTRY_MISMATCH", "registry snapshot failed its integrity check");
  if (registry.scope.tenant !== scope.tenant || (registry.scope.session !== undefined && registry.scope.session !== scope.session))
    throw new AONError("AON_E_REGISTRY_MISMATCH", "registry belongs to a different tenant or session");
  const dec = new Decoder(text, resolveLimits(options.limits), registry);
  const value = dec.document();
  if (dec.context && (dec.headerRegistry?.id !== registry.id || dec.headerRegistry?.rhash !== registry.hash))
    throw new AONError("AON_E_REGISTRY_MISMATCH", "document is pinned to a different registry snapshot");
  return value;
}
