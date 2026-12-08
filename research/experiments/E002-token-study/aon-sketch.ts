// DISPOSABLE RESEARCH SKETCH of AON Text (doc 05 draft 0.1) — NOT the production library.
// Purpose: produce real AON text for token measurement (E002) and prove round-trip on the benchmark corpus.
// Scope: JSON data model only; codecs const + seq; typed columns uuid/decimal; references (text + context).
// Deliberately simple (recursive, no limits). Never import from packages/.

type J = null | boolean | number | string | J[] | { [k: string]: J };
type Obj = { [k: string]: J };

export interface SketchOptions {
  profile: "text" | "context";
  codecs: boolean;   // const + seq column codecs
  refs: boolean;     // reference aliasing (text: label + ref columns; context: ids moved to registry)
  types: boolean;    // :uuid / :decimal column types
  jsonFallback?: boolean; // `key: @json <compact JSON>` when cheaper (irregular/nested subtrees)
  max?: boolean;          // aon-max: delta, base58 uuids, implicit labels (high LLM complexity)
}
export interface Registry { [prefix: string]: string[] }
export interface EncodeOut { text: string; registry: Registry }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const DECIMAL = /^-?(0|[1-9][0-9]*)\.[0-9]+$/;
const NUMLIKE = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;
const BAREKEY = /^[A-Za-z_][A-Za-z0-9_.-]*$/;
const ALIAS = /^[A-Z]{1,3}[1-9][0-9]*$/;
const KEYENTRY = /^("(?:[^"\\]|\\.)*"|[A-Za-z_][A-Za-z0-9_.-]*):( |$)/;
const NUMBER = /^-?(0|[1-9][0-9]*)(\.[0-9]+)?([eE][+-]?[0-9]+)?$/;

const isObj = (v: J): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const isPrim = (v: J) => v === null || typeof v !== "object";
const ind = (d: number) => "  ".repeat(d);

// ───────────────────────── quoting ─────────────────────────
type Pos = "value" | "cell" | "item";
function str(s: string, pos: Pos): string {
  const need =
    s === "" || /^\s|\s$/.test(s) || s === "null" || s === "true" || s === "false" || NUMLIKE.test(s) ||
    /^["@%~#[{]/.test(s) || s === "-" || s.startsWith("- ") || /[\u0000-\u001f\u007f]/.test(s) ||
    (pos === "cell" && s.includes(",")) ||
    (pos === "item" && KEYENTRY.test(s));
  return need ? JSON.stringify(s) : s;
}
const num = (n: number) => (Object.is(n, -0) ? "-0" : String(n));
function scalar(v: J, pos: Pos): string {
  if (v === null) return "null";
  if (typeof v === "boolean") return String(v);
  if (typeof v === "number") {
    if (!Number.isFinite(v)) return `%f64(${Number.isNaN(v) ? "NaN" : v > 0 ? "Inf" : "-Inf"})`;
    return num(v);
  }
  return str(v as string, pos);
}
const key = (k: string) => (BAREKEY.test(k) ? k : JSON.stringify(k));

// ───────────────────────── reference analysis ─────────────────────────
export interface RefPlan {
  owners: Map<string, { prefix: string; idKey: string; index: Map<string, number> }>; // tablePath → namespace
  fk: Map<string, Map<string, string>>; // tablePath → (column → prefix)
}
/** Finds top-level arrays of objects with a unique uuid `id` column (owners) and uuid columns elsewhere whose
 *  values are all owned ids (FKs). Text profile: owner only if referenced. Context: every unique uuid id column. */
export function planRefs(root: J, profile: "text" | "context"): RefPlan {
  const plan: RefPlan = { owners: new Map(), fk: new Map() };
  if (!isObj(root)) return plan;
  const tables = Object.entries(root).filter(([, v]) => Array.isArray(v) && v.length > 0 && v.every(isObj)) as [string, Obj[]][];
  const used = new Set<string>();
  const candidates = new Map<string, { idKey: string; ids: string[] }>();
  for (const [name, rows] of tables) {
    const ids = rows.map((r) => r.id);
    if (ids.every((x) => typeof x === "string" && UUID.test(x)) && new Set(ids).size === ids.length) candidates.set(name, { idKey: "id", ids: ids as string[] });
  }
  const idOwner = new Map<string, string>();
  for (const [name, c] of candidates) for (const id of c.ids) idOwner.set(id, name);
  const referenced = new Set<string>();
  for (const [name, rows] of tables) {
    const cols = new Set(rows.flatMap((r) => Object.keys(r)));
    for (const col of cols) {
      if (candidates.has(name) && col === "id") continue;
      const vals = rows.map((r) => r[col]).filter((v) => v !== undefined && v !== null);
      if (vals.length === 0 || !vals.every((v) => typeof v === "string" && idOwner.has(v))) continue;
      const owners = new Set(vals.map((v) => idOwner.get(v as string)!));
      if (owners.size !== 1) continue;
      const owner = [...owners][0]!;
      referenced.add(owner);
      if (!plan.fk.has(name)) plan.fk.set(name, new Map());
      plan.fk.get(name)!.set(col, owner);
    }
  }
  for (const [name, c] of candidates) {
    if (profile === "text" && !referenced.has(name)) continue;
    let p = name.slice(0, 1).toUpperCase();
    for (let i = 1; used.has(p) && i < name.length; i++) p = (name.slice(0, 1) + name.slice(i, i + 1)).toUpperCase();
    if (!/^[A-Z]{1,3}$/.test(p) || used.has(p)) continue;
    used.add(p);
    plan.owners.set(name, { prefix: p, idKey: c.idKey, index: new Map(c.ids.map((id, i) => [id, i + 1])) });
  }
  // resolve FK owner names → prefixes; drop FKs to non-owners
  for (const [t, cols] of plan.fk) for (const [col, owner] of cols) {
    const o = plan.owners.get(owner);
    if (o) cols.set(col, o.prefix); else cols.delete(col);
  }
  return plan;
}

// ───────────────────────── encoder ─────────────────────────
/** Table-eligible when every element is a non-empty object with a consistent key order. Non-primitive values
 *  are allowed: uniform flat objects become column groups `k{a,b}`, anything else becomes a JSON cell. */
function tableColumns(rows: Obj[]): string[] | null {
  if (rows.length === 0 || !rows.every((r) => isObj(r) && Object.keys(r).length > 0)) return null;
  const order: string[] = [];
  for (const r of rows) for (const k of Object.keys(r)) if (!order.includes(k)) order.push(k);
  // each row's keys must follow the union order (exact key order on decode)
  for (const r of rows) {
    let last = -1;
    for (const k of Object.keys(r)) { const i = order.indexOf(k); if (i < last) return null; last = i; }
  }
  const present = rows.reduce((a, r) => a + Object.keys(r).length, 0);
  if (present < 0.3 * rows.length * order.length) return null; // too sparse → block list (the @json fallback compares anyway)
  return order;
}

interface Ctx { opt: SketchOptions; plan: RefPlan; registry: Registry; path: string }

// ───────────────────────── column codecs ─────────────────────────
// Every codec is chosen only after EXACT verification over all values (never inferred from samples).
const ISO_MS = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const ISO_S = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
export function uuidTo58(u: string): string { let n = BigInt("0x" + u.replace(/-/g, "")), o = ""; while (n > 0n) { o = B58[Number(n % 58n)] + o; n /= 58n; } return o || "1"; }
export function uuidFrom58(s: string): string {
  let n = 0n;
  for (const ch of s) { const v = B58.indexOf(ch); if (v < 0) throw new Error("bad base58"); n = n * 58n + BigInt(v); }
  const h = n.toString(16).padStart(32, "0");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
const isoFmt = (ms: number, withMs: boolean) => { const s = new Date(ms).toISOString(); return withMs ? s : s.replace(/\.\d{3}Z$/, "Z"); };
const stepStr = (ms: number) => (ms % 1000 === 0 ? `${ms / 1000}s` : `${ms}ms`);
/** v_i = a + floor(i/k)·d ; returns [a,d,k] or null */
function seqParams(nums: number[]): [number, number, number] | null {
  if (nums.length < 3) return null;
  let k = 1;
  while (k < nums.length && nums[k] === nums[0]) k++;
  if (k === nums.length) return null; // constant → const codec instead
  const a = nums[0]!, d = nums[k]! - a;
  for (let i = 0; i < nums.length; i++) if (nums[i] !== a + Math.floor(i / k) * d) return null;
  return [a, d, k];
}
const cellLen = (cells: string[]) => cells.reduce((s, x) => s + x.length + 1, 0);

interface ColumnPlan { spec: string; cell?: (v: J, i: number) => string }
function analyzeColumn(c: string, vals: (J | undefined)[], allPresent: boolean, opt: SketchOptions, isOwnerId: boolean): ColumnPlan {
  const k = key(c), n = vals.length;
  const raw = (): ColumnPlan => ({ spec: k, cell: (v) => scalar(v, "cell") });
  if (opt.codecs && allPresent && n >= 2) {
    const v0 = vals[0]!;
    if (vals.every((v) => v === v0 && (typeof v !== "number" || Object.is(v, v0)))) return { spec: `${k}=${scalar(v0, "cell")}` };
    // integer seq with optional repeat k
    if (vals.every((v) => Number.isSafeInteger(v) && !Object.is(v, -0))) {
      const p = seqParams(vals as number[]);
      if (p) return { spec: `${k}=seq(${p[0]},${p[1]}${p[2] > 1 ? "," + p[2] : ""})` };
    }
    if (vals.every((v) => typeof v === "string")) {
      const s = vals as string[];
      // datetime seq
      const withMs = s.every((x) => ISO_MS.test(x)), noMs = s.every((x) => ISO_S.test(x));
      if (withMs || noMs) {
        const ms = s.map((x) => Date.parse(x));
        const p = seqParams(ms);
        if (p && s.every((x, i) => x === isoFmt(p[0] + Math.floor(i / p[2]) * p[1], withMs)))
          return { spec: `${k}:datetime=seq(${s[0]},${stepStr(p[1])}${p[2] > 1 ? "," + p[2] : ""})` };
      }
      // cycle (period p)
      for (let per = 2; per <= Math.min(64, Math.floor(n / 2)); per++) {
        if (s.every((x, i) => x === s[i % per])) { return { spec: `${k}=cycle(${s.slice(0, per).map((x) => scalar(x, "cell")).join(",")})` }; }
        if (s[per] === s[0] && !s.every((x, i) => x === s[i % per])) break; // cheap exit: first repeat didn't hold
      }
      // fmt: prefix + (zero-padded) integer seq + suffix
      let pre = s[0]!, suf = s[0]!;
      for (const x of s) { while (!x.startsWith(pre)) pre = pre.slice(0, -1); while (!x.endsWith(suf)) suf = suf.slice(1); }
      while (/\d$/.test(pre)) pre = pre.slice(0, -1);
      while (/^\d/.test(suf)) suf = suf.slice(1);
      const mids = s.map((x) => x.slice(pre.length, x.length - suf.length));
      if (mids.every((m) => /^\d{1,15}$/.test(m))) {
        const w = mids[0]!.length, padded = mids.every((m) => m.length === w) && mids.some((m) => m.startsWith("0") && m.length > 1);
        const ok = padded || mids.every((m) => m === String(Number(m)));
        const p = ok ? seqParams(mids.map(Number)) : null;
        if (p && mids.every((m, i) => m === (padded ? String(p[0] + Math.floor(i / p[2]) * p[1]).padStart(w, "0") : String(p[0] + Math.floor(i / p[2]) * p[1]))))
          return { spec: `${k}=fmt(${JSON.stringify(pre + (padded ? `{:0${w}}` : "{}") + suf)},seq(${p[0]},${p[1]}${p[2] > 1 ? "," + p[2] : ""}))` };
      }
    }
  }
  const strs = vals.filter((v): v is string => typeof v === "string");
  const allStr = strs.length > 0 && strs.length === vals.filter((v) => v !== undefined && v !== null).length;
  let type = "";
  if (isOwnerId) type = "uuid";
  else if (opt.types && allStr) {
    if (strs.every((v) => UUID.test(v))) type = "uuid";
    else if (strs.every((v) => DECIMAL.test(v))) type = "decimal";
  }
  // aon-max: delta for decimal strings / integers (high complexity; machine profile only)
  if (opt.max && opt.codecs && allPresent && n >= 3) {
    if (type === "decimal" && strs.length === n) {
      const scale = strs[0]!.split(".")[1]!.length;
      if (strs.every((x) => x.split(".")[1]!.length === scale)) {
        const ints = strs.map((x) => BigInt(x.replace(".", "")));
        const deltas = ints.slice(1).map((x, i) => (x - ints[i]!).toString());
        const q = "0." + "0".repeat(scale - 1) + "1";
        const spec = `${k}:decimal=delta(${strs[0]};${deltas.join(",")};${q})`;
        if (spec.length < cellLen(strs)) return { spec };
      }
    }
    if (vals.every((v) => Number.isSafeInteger(v))) {
      const nums = vals as number[];
      const spec = `${k}=delta(${nums[0]};${nums.slice(1).map((x, i) => x - nums[i]!).join(",")};1)`;
      if (spec.length < cellLen(nums.map(String))) return { spec };
    }
  }
  if (opt.max && !type && allStr && strs.length === n && strs.every((v) => v.length >= 16 && v.length % 2 === 0 && /^[0-9a-f]+$/.test(v)))
    return { spec: `${k}:hex64`, cell: (v) => Buffer.from(v as string, "hex").toString("base64url") };
  if (opt.max && type === "uuid" && !isOwnerId) return { spec: `${k}:uuid58`, cell: (v) => (v === null ? "null" : uuidTo58(v as string)) };
  if (type) {
    const T = type;
    return { spec: `${k}:${T}`, cell: (v) => (typeof v === "string" ? v : scalar(v, "cell")) };
  }
  // shared prefix for string columns (cells hold the remainder)
  if (opt.codecs && allStr && strs.length === n && n >= 3) {
    let pre = strs[0]!;
    for (const x of strs) while (!x.startsWith(pre)) pre = pre.slice(0, -1);
    if (pre.length >= 4 && strs.every((x) => x.length > pre.length)) {
      const cells = strs.map((x) => scalar(x.slice(pre.length), "cell"));
      if (cellLen(cells) + pre.length + 12 < cellLen(strs.map((x) => scalar(x, "cell"))))
        return { spec: `${k} prefix=${JSON.stringify(pre)}`, cell: (v) => scalar((v as string).slice(pre.length), "cell") };
    }
  }
  return raw();
}

function emitTable(rows: Obj[], cols: string[], head: string, rowDepth: number, ctx: Ctx, out: string[]) {
  const { opt, plan } = ctx;
  const owner = opt.refs ? plan.owners.get(ctx.path) : undefined;
  const fks = opt.refs ? plan.fk.get(ctx.path) : undefined;
  const specs: string[] = [];
  const cellFns: ((r: Obj, i: number) => string)[] = [];
  if (owner && opt.profile === "text") {
    if (opt.max) specs.push(`@:${owner.prefix}=rows`); // implicit labels: row k is alias P<k>, no cell
    else { specs.push(`@:${owner.prefix}`); cellFns.push((_, i) => `${owner.prefix}${i + 1}`); }
  }
  if (owner && opt.profile === "context") ctx.registry[owner.prefix] = rows.map((r) => r[owner.idKey] as string);
  for (const c of cols) {
    const vals = rows.map((r) => r[c]);
    const allPresent = vals.every((v) => v !== undefined);
    if (vals.some((v) => v !== undefined && !isPrim(v))) {
      // column group: every row has a non-empty flat object with the same key order
      const first = vals[0];
      const sub = isObj(first as J) ? Object.keys(first as Obj) : [];
      const isGroup = allPresent && sub.length > 0 && vals.every((v) => isObj(v as J) && Object.keys(v as Obj).join("\u0000") === sub.join("\u0000") && Object.values(v as Obj).every(isPrim));
      if (isGroup) {
        specs.push(`${key(c)}{${sub.map(key).join(",")}}`);
        for (const s of sub) cellFns.push((r) => scalar((r[c] as Obj)[s]!, "cell"));
      } else {
        specs.push(key(c));
        cellFns.push((r) => (r[c] === undefined ? "~" : isPrim(r[c]!) ? scalar(r[c]!, "cell") : JSON.stringify(r[c]))); // JSON cell
      }
      continue;
    }
    if (owner && opt.profile === "context" && c === owner.idKey) {
      specs.push(`${key(c)}@:${owner.prefix}`);
      cellFns.push((_, i) => `${owner.prefix}${i + 1}`);
      continue;
    }
    const fkPrefix = fks?.get(c);
    if (fkPrefix) {
      const o = [...plan.owners.values()].find((x) => x.prefix === fkPrefix)!;
      specs.push(`${key(c)}:ref(${fkPrefix})`);
      cellFns.push((r) => (r[c] === undefined ? "~" : r[c] === null ? "null" : `${fkPrefix}${o.index.get(r[c] as string)}`));
      continue;
    }
    const isOwnerId = !!owner && opt.profile === "text" && c === owner.idKey;
    const col = analyzeColumn(c, vals, allPresent, opt, isOwnerId);
    specs.push(col.spec);
    if (col.cell) cellFns.push((r, i) => (r[c] === undefined ? "~" : col.cell!(r[c]!, i)));
  }
  out.push(`${head}@table(${rows.length})${specs.length ? " " + specs.join(",") : ""}`);
  for (let i = 0; i < rows.length; i++) {
    if (cellFns.length) out.push(ind(rowDepth) + cellFns.map((f) => f(rows[i]!, i)).join(","));
  }
}

function emitArray(arr: J[], head: string, depth: number, ctx: Ctx, out: string[], rowDepth: number) {
  const cols = tableColumns(arr as Obj[]);
  if (cols) return emitTable(arr as Obj[], cols, head, rowDepth, ctx, out);
  if (arr.every(isPrim)) {
    out.push(`${head}@list(${arr.length})${arr.length ? " " + arr.map((v) => scalar(v, "cell")).join(",") : ""}`);
    return;
  }
  out.push(`${head}@list(${arr.length})`);
  for (const item of arr) emitItem(item, depth + 1, { ...ctx, path: ctx.path + "[]" }, out);
}

function emitItem(v: J, d: number, ctx: Ctx, out: string[]) {
  const dash = ind(d) + "- ";
  if (isPrim(v)) { out.push(dash + scalar(v, "item")); return; }
  if (Array.isArray(v)) { emitArray(v, dash, d, ctx, out, d + 1); return; }
  const o = v as Obj;
  if (Object.keys(o).length === 0) { out.push(dash + "{}"); return; }
  const sub: string[] = [];
  emitEntries(o, d + 1, ctx, sub);
  sub[0] = dash + sub[0]!.slice((d + 1) * 2);
  out.push(...sub);
}

function emitEntries(o: Obj, d: number, ctx: Ctx, out: string[]) {
  for (const [k, v] of Object.entries(o)) {
    const head = `${ind(d)}${key(k)}: `;
    const sub = { ...ctx, path: d === 0 ? k : ctx.path + "." + k };
    if (isPrim(v)) { out.push(head + scalar(v, "value")); continue; }
    if (!Array.isArray(v) && Object.keys(v).length === 0) { out.push(head + "{}"); continue; }
    const aonLines: string[] = [];
    // keyed table: object whose values are uniform flat objects → `@key` column
    const keyedCols = !Array.isArray(v) && Object.keys(v).length >= 2 ? tableColumns(Object.values(v) as Obj[]) : null;
    if (keyedCols && !keyedCols.includes("@key")) {
      const rows = Object.entries(v as Obj).map(([kk, r]) => ({ "@key": kk, ...(r as Obj) }));
      emitTable(rows, ["@key", ...keyedCols], head, d, sub, aonLines);
      aonLines[0] = aonLines[0]!.replace(/ "@key"(?=[,:= ]|$)/, " @key");
    } else if (Array.isArray(v)) emitArray(v, head, d, sub, aonLines, d);
    else { aonLines.push(`${ind(d)}${key(k)}:`); emitEntries(v, d + 1, sub, aonLines); }
    // @json escape hatch (FAST heuristic: compare characters). Never used for subtrees that carry references,
    // because @json content is opaque to the alias machinery.
    const carriesRefs = ctx.opt.refs && (ctx.plan.owners.has(sub.path) || ctx.plan.fk.has(sub.path));
    if (ctx.opt.jsonFallback && !carriesRefs) {
      const alt = head + "@json " + JSON.stringify(v);
      const aonChars = aonLines.reduce((a, l) => a + l.length + 1, 0);
      if (alt.length + 1 < aonChars) { out.push(alt); continue; }
    }
    out.push(...aonLines);
  }
}

export function encode(value: J, opt: SketchOptions): EncodeOut {
  const plan = opt.refs ? planRefs(value, opt.profile) : { owners: new Map(), fk: new Map() };
  const ctx: Ctx = { opt, plan, registry: {}, path: "" };
  const out: string[] = [];
  if (isObj(value) && Object.keys(value).length > 0) emitEntries(value, 0, ctx, out);
  else if (Array.isArray(value)) emitArray(value, "", -1, ctx, out, 0);
  else out.push("@value " + (isObj(value) ? "{}" : scalar(value, "value")));
  const header = opt.profile === "context" && Object.keys(ctx.registry).length ? ["@aon 0.1 profile=context registry=sketch rhash=0000000000000000"] : [];
  return { text: [...header, ...out].join("\n"), registry: ctx.registry };
}

// ───────────────────────── decoder (subset) ─────────────────────────
interface Line { depth: number; text: string; no: number }
class P {
  i = 0;
  lines: Line[];
  aliases = new Map<string, string[]>();
  registry: Registry;
  constructor(src: string, registry: Registry) {
    this.registry = registry;
    this.lines = src.split("\n").map((raw, no) => {
      const sp = raw.length - raw.trimStart().length;
      if (sp % 2) throw new Error(`line ${no + 1}: odd indentation`);
      return { depth: sp / 2, text: raw.slice(sp), no: no + 1 };
    }).filter((l) => l.text !== "" && !l.text.startsWith("#"));
    for (const [p, ids] of Object.entries(registry)) this.aliases.set(p, ids);
  }
  peek() { return this.lines[this.i]; }
  fail(msg: string): never { throw new Error(`line ${this.peek()?.no ?? "EOF"}: ${msg}`); }

  parseScalar(s: string): J {
    if (s === "null") return null;
    if (s === "true") return true;
    if (s === "false") return false;
    if (NUMBER.test(s)) return s === "-0" ? -0 : Number(s);
    if (s.startsWith('"') || s.startsWith("[") || s.startsWith("{")) return JSON.parse(s);
    const f = /^%f64\((NaN|Inf|-Inf)\)$/.exec(s);
    if (f) return f[1] === "NaN" ? NaN : f[1] === "Inf" ? Infinity : -Infinity;
    return s;
  }
  /** split a cell line on unquoted commas, keeping quoted cells intact */
  cells(s: string): string[] {
    const out: string[] = [];
    let i = 0;
    while (i <= s.length) {
      if (s[i] === "[" || s[i] === "{") {
        // JSON cell: bracket-balanced, string-aware scan (strings starting with [ or { are always quoted)
        let depth = 0, j = i, inStr = false;
        for (; j < s.length; j++) {
          const ch = s[j];
          if (inStr) { if (ch === "\\") j++; else if (ch === '"') inStr = false; continue; }
          if (ch === '"') inStr = true;
          else if (ch === "[" || ch === "{") depth++;
          else if (ch === "]" || ch === "}") { depth--; if (depth === 0) break; }
        }
        out.push(s.slice(i, j + 1));
        i = j + 1;
        if (i < s.length && s[i] !== ",") this.fail("garbage after JSON cell");
        i++;
        if (i > s.length) break;
        continue;
      }
      if (s[i] === '"') {
        let j = i + 1;
        while (j < s.length && s[j] !== '"') j += s[j] === "\\" ? 2 : 1;
        out.push(s.slice(i, j + 1));
        i = j + 1;
        if (i < s.length && s[i] !== ",") this.fail("garbage after quoted cell");
        i++;
      } else {
        const j = s.indexOf(",", i);
        out.push(j < 0 ? s.slice(i) : s.slice(i, j));
        if (j < 0) break;
        i = j + 1;
        if (i === s.length) { out.push(""); break; }
      }
    }
    return out;
  }
  specs(s: string): string[] {
    const out: string[] = [];
    let depth = 0, q = false, cur = "";
    for (let i = 0; i < s.length; i++) {
      const c = s[i]!;
      if (q) { cur += c; if (c === "\\") cur += s[++i]; else if (c === '"') q = false; continue; }
      if (c === '"') q = true;
      if (c === "(" || c === "{") depth++;
      if (c === ")" || c === "}") depth--;
      if (c === "," && depth === 0) { out.push(cur); cur = ""; } else cur += c;
    }
    if (cur) out.push(cur);
    return out;
  }
  splitKey(t: string): [string, string] | null {
    const m = KEYENTRY.exec(t);
    if (!m) return null;
    const k = m[1]!.startsWith('"') ? JSON.parse(m[1]!) : m[1]!;
    return [k, t.slice(m[0].length)];
  }

  /** split codec arguments on top-level commas, respecting quotes and nested parens */
  args(s: string, sep = ","): string[] {
    const out: string[] = [];
    let depth = 0, q = false, cur = "";
    for (let i = 0; i < s.length; i++) {
      const c = s[i]!;
      if (q) { cur += c; if (c === "\\") cur += s[++i]; else if (c === '"') q = false; continue; }
      if (c === '"') q = true;
      if (c === "(") depth++;
      if (c === ")") depth--;
      if (c === sep && depth === 0) { out.push(cur); cur = ""; } else cur += c;
    }
    out.push(cur);
    return out;
  }

  table(head: string, rowDepth: number): J {
    const m = /^@table\((\d+)\)(?: (.*))?$/.exec(head);
    if (!m) this.fail("bad table header");
    const n = Number(m[1]);
    // gen: no-cell value generator; cell: cell → value
    type Spec = { key?: string; kind: "label" | "labelrows" | "labelfield" | "gen" | "ref" | "cell" | "group"; prefix?: string; type?: string; gen?: (i: number) => J; pre?: string; sub?: string[] };
    const seqFn = (a: number, d: number, k: number) => (i: number) => a + Math.floor(i / k) * d;
    const specs: Spec[] = this.specs(m[2] ?? "").map((raw): Spec => {
      let lm = /^@:([A-Z]{1,3})$/.exec(raw);
      if (lm) return { kind: "label", prefix: lm[1] };
      lm = /^@:([A-Z]{1,3})=rows$/.exec(raw);
      if (lm) return { kind: "labelrows", prefix: lm[1] };
      lm = /^(.+)@:([A-Z]{1,3})$/.exec(raw);
      if (lm) return { kind: "labelfield", key: lm[1]!.startsWith('"') ? JSON.parse(lm[1]!) : lm[1], prefix: lm[2] };
      let k: string, rest: string;
      if (raw.startsWith("@key")) { k = "@key"; rest = raw.slice(4); }
      else if (raw.startsWith('"')) { let end = 1; while (raw[end] !== '"') end += raw[end] === "\\" ? 2 : 1; k = JSON.parse(raw.slice(0, end + 1)); rest = raw.slice(end + 1); }
      else { const mm = /^([A-Za-z_][A-Za-z0-9_.-]*)(.*)$/.exec(raw)!; k = mm[1]!; rest = mm[2]!; }
      const gm = /^\{(.*)\}$/.exec(rest);
      if (gm) return { key: k, kind: "group", sub: this.args(gm[1]!).map((x) => (x.startsWith('"') ? JSON.parse(x) : x)) };
      let pre: string | undefined;
      const pm = /^(.*?) prefix=("(?:[^"\\]|\\.)*")$/.exec(rest);
      if (pm) { rest = pm[1]!; pre = JSON.parse(pm[2]!); }
      let type: string | undefined;
      const tm = /^:([a-z0-9]+(?:\([A-Z]{1,3}\))?)(.*)$/.exec(rest);
      if (tm) { type = tm[1]; rest = tm[2]!; }
      if (type?.startsWith("ref(")) return { key: k, kind: "ref", prefix: type.slice(4, -1) };
      if (rest.startsWith("=")) {
        const body = rest.slice(1);
        const call = /^(seq|cycle|fmt|delta)\((.*)\)$/.exec(body);
        if (call) {
          const [, fn, inner] = call;
          if (fn === "seq" && type === "datetime") {
            const [start, step, kk] = this.args(inner!);
            const withMs = ISO_MS.test(start!), t0 = Date.parse(start!);
            const stepMs = step!.endsWith("ms") ? Number(step!.slice(0, -2)) : Number(step!.slice(0, -1)) * 1000;
            const f = seqFn(t0, stepMs, Number(kk ?? 1));
            return { key: k, kind: "gen", gen: (i) => isoFmt(f(i), withMs) };
          }
          if (fn === "seq") { const [a, d, kk] = this.args(inner!).map(Number); return { key: k, kind: "gen", gen: seqFn(a!, d!, kk ?? 1) }; }
          if (fn === "cycle") { const vals = this.args(inner!).map((x) => this.parseScalar(x)); return { key: k, kind: "gen", gen: (i) => vals[i % vals.length]! }; }
          if (fn === "fmt") {
            const [tpl, sq] = this.args(inner!);
            const t = JSON.parse(tpl!) as string;
            const [a, d, kk] = this.args(/^seq\((.*)\)$/.exec(sq!)![1]!).map(Number);
            const f = seqFn(a!, d!, kk ?? 1), pad = /\{:0(\d+)\}/.exec(t);
            return { key: k, kind: "gen", gen: (i) => t.replace(/\{(:0\d+)?\}/, pad ? String(f(i)).padStart(Number(pad[1]), "0") : String(f(i))) };
          }
          if (fn === "delta") {
            const [first, ds, q] = this.args(inner!, ";");
            const deltas = ds ? ds.split(",") : [];
            if (type === "decimal") {
              const scale = q!.split(".")[1]!.length;
              let cur = BigInt(first!.replace(".", ""));
              const vals = [cur, ...deltas.map((x) => (cur += BigInt(x)))];
              const fmtDec = (v: bigint) => { const neg = v < 0n; const s = (neg ? -v : v).toString().padStart(scale + 1, "0"); return (neg ? "-" : "") + s.slice(0, -scale) + "." + s.slice(-scale); };
              return { key: k, kind: "gen", gen: (i) => fmtDec(vals[i]!) };
            }
            let cur = Number(first);
            const vals = [cur, ...deltas.map((x) => (cur += Number(x)))];
            return { key: k, kind: "gen", gen: (i) => vals[i]! };
          }
        }
        const v = this.parseScalar(body);
        return { key: k, kind: "gen", gen: () => v };
      }
      return { key: k, kind: "cell", type, pre };
    });
    const cellCount = specs.reduce((a, s) => a + (s.kind === "gen" || s.kind === "labelrows" ? 0 : s.kind === "group" ? s.sub!.length : 1), 0);
    const rows: Obj[] = [];
    for (let i = 0; i < n; i++) {
      const cells = cellCount ? (() => {
        const l = this.peek();
        if (!l || l.depth !== rowDepth) this.fail(`expected row ${i + 1}/${n}`);
        this.i++;
        return this.cells(l.text);
      })() : [];
      if (cells.length !== cellCount) this.fail(`cell count ${cells.length} ≠ ${cellCount}`);
      const o: Obj = {};
      let ci = 0;
      for (const s of specs) {
        if (s.kind === "labelrows") continue;
        if (s.kind === "gen") { o[s.key!] = s.gen!(i); continue; }
        if (s.kind === "group") {
          const g: Obj = {};
          for (const sk of s.sub!) Object.defineProperty(g, sk, { value: this.parseScalar(cells[ci++]!), enumerable: true, writable: true, configurable: true });
          o[s.key!] = g;
          continue;
        }
        const c = cells[ci++]!;
        if (s.kind === "label" || s.kind === "labelfield") {
          if (c !== `${s.prefix}${i + 1}`) this.fail(`label ${c} out of sequence`);
          if (s.kind === "labelfield") {
            const ids = this.registry[s.prefix!];
            if (!ids || !ids[i]) this.fail(`registry missing ${c}`);
            o[s.key!] = ids[i]!;
          }
          continue;
        }
        if (c === "~") continue;
        if (s.kind === "ref") {
          if (c === "null") { o[s.key!] = null; continue; }
          (o as Record<string, unknown>)[s.key!] = { __alias: c }; // resolved after the whole document is read
          continue;
        }
        if (s.type === "uuid58" && c !== "null") { o[s.key!] = uuidFrom58(c); continue; }
        if (s.type === "hex64" && c !== "null") { o[s.key!] = Buffer.from(c, "base64url").toString("hex"); continue; }
        if (s.pre !== undefined) { o[s.key!] = s.pre + (this.parseScalar(c) as string); continue; }
        if (s.key === "@key") { o[s.key] = c.startsWith('"') ? JSON.parse(c) : c; continue; }
        o[s.key!] = s.type && !c.startsWith('"') && c !== "null" ? c : this.parseScalar(c);
      }
      rows.push(o);
    }
    // owner tables (text profile): the label namespace maps to this table's uuid column
    const label = specs.find((s) => s.kind === "label" || s.kind === "labelrows");
    if (label) {
      const idSpec = specs.find((s) => s.type === "uuid" && s.key === "id") ?? specs.find((s) => s.type === "uuid");
      this.aliases.set(label.prefix!, rows.map((r) => r[idSpec!.key!] as string));
    }
    if (specs[0]?.key === "@key") {
      const obj: Obj = {};
      for (const r of rows) {
        const { "@key": kk, ...rest } = r;
        Object.defineProperty(obj, kk as string, { value: rest, enumerable: true, writable: true, configurable: true });
      }
      return obj;
    }
    return rows;
  }

  list(head: string, d: number): J[] {
    const m = /^@list\((\d+)\)(?: (.*))?$/.exec(head);
    if (!m) this.fail("bad list header");
    const n = Number(m[1]);
    if (m[2] !== undefined) {
      const cells = this.cells(m[2]);
      if (cells.length !== n) this.fail("inline list count mismatch");
      return cells.map((c) => this.parseScalar(c));
    }
    const out: J[] = [];
    for (let k = 0; k < n; k++) {
      const l = this.peek();
      if (!l || l.depth !== d + 1 || !l.text.startsWith("- ")) this.fail(`expected list item ${k + 1}/${n}`);
      out.push(this.item(l.depth));
    }
    return out;
  }

  item(D: number): J {
    const l = this.peek()!;
    const t = l.text.slice(2);
    if (t.startsWith("@table(")) { this.i++; return this.table(t, D + 1); }
    if (t.startsWith("@list(")) { this.i++; return this.list(t, D); }
    if (t === "{}") { this.i++; return {}; }
    if (this.splitKey(t)) {
      // object item: rewrite this line as an entry at depth D+1 and parse an object body there
      this.lines[this.i] = { depth: D + 1, text: t, no: l.no };
      return this.object(D + 1);
    }
    this.i++;
    return this.parseScalar(t);
  }

  object(d: number): Obj {
    const o: Obj = {};
    while (this.peek() && this.peek()!.depth === d && !this.peek()!.text.startsWith("- ")) {
      const l = this.peek()!;
      const kv = this.splitKey(l.text);
      if (!kv) this.fail(`expected key: ${l.text.slice(0, 40)}`);
      const [k, rest] = kv;
      if (Object.prototype.hasOwnProperty.call(o, k)) this.fail(`duplicate key ${k}`);
      this.i++;
      let v: J;
      if (rest === "") v = this.object(d + 1);
      else if (rest === "{}") v = {};
      else if (rest.startsWith("@json ")) v = JSON.parse(rest.slice(6));
      else if (rest.startsWith("@table(")) v = this.table(rest, d);
      else if (rest.startsWith("@list(")) v = this.list(rest, d);
      else v = this.parseScalar(rest);
      Object.defineProperty(o, k, { value: v, enumerable: true, writable: true, configurable: true });
    }
    return o;
  }

  resolve(v: unknown): J {
    if (Array.isArray(v)) return v.map((x) => this.resolve(x));
    if (v && typeof v === "object") {
      const a = (v as { __alias?: string }).__alias;
      if (typeof a === "string") {
        const m = /^([A-Z]{1,3})([1-9][0-9]*)$/.exec(a);
        const ids = m && this.aliases.get(m[1]!);
        const id = ids?.[Number(m![2]) - 1];
        if (!id) throw new Error(`undefined alias ${a}`);
        return id;
      }
      const o: Obj = {};
      for (const [k, x] of Object.entries(v)) Object.defineProperty(o, k, { value: this.resolve(x), enumerable: true, writable: true, configurable: true });
      return o;
    }
    return v as J;
  }
}

export function decode(text: string, registry: Registry = {}): J {
  const p = new P(text, registry);
  const first = p.peek();
  if (first?.text.startsWith("@aon ")) {
    if (first.text.includes("profile=context") && Object.keys(registry).length === 0) throw new Error("AON_E_REGISTRY_REQUIRED");
    p.i++;
  }
  const f = p.peek();
  let v: J;
  if (!f) v = {};
  else if (f.text.startsWith("@value ")) v = p.parseScalar(f.text.slice(7));
  else if (f.text.startsWith("@table(")) { p.i++; v = p.table(f.text, 0); }
  else if (f.text.startsWith("@list(")) { p.i++; v = p.list(f.text, -1); }
  else v = p.object(0);
  if (p.i < p.lines.length) p.fail("trailing content");
  return p.resolve(v);
}
