// AON Text encoder (doc 05). Produces canonical, deterministic output for a given (input, options).
import { AONError } from "../errors.ts";
import { checkMaxDepth } from "../limits.ts";
import type { AONObject, AONValue, ContextEncodeOptions, ContextEncodeResult, EncodeOptions } from "../types.ts";
import { formatKey, formatScalar, isPlainObject, isPrimitive, own } from "../shared/text.ts";
import { createRegistry } from "../registry.ts";
import { analyzeColumn } from "./columns.ts";
import { emptyPlan, planRefs, type RefPlan } from "./refs.ts";

interface Settings {
  profile: "text" | "context";
  codecs: boolean;
  types: boolean;
  refs: boolean;
  jsonFallback: boolean;
  machine: boolean;
}
interface State {
  s: Settings;
  plan: RefPlan;
  registry: Record<string, string[]>;
  nonCore: Set<string>;
}

const indent = (d: number) => "  ".repeat(Math.max(0, d));

/** Rejects values outside the AON data model before any output is produced. */
function validateInput(v: unknown, maxDepth: number): void {
  // Ancestors of the current value: a cycle can only point back to one of them, and depth is bounded by maxDepth,
  // so a linear scan of this short stack is cheaper than WeakSet add/has/delete for every container.
  const stack: object[] = [];
  // The JSON-pointer path is only built when an error is thrown (keeping a key stack is far cheaper than
  // concatenating a path string for every value on the happy path).
  const keys: (string | number)[] = [];
  const fail = (code: "AON_E_LIMIT_DEPTH" | "AON_E_UNSUPPORTED_VALUE" | "AON_E_CYCLE", msg: string): never => {
    throw new AONError(code, msg, { path: keys.length ? "/" + keys.join("/") : "" });
  };
  // Per container: code = 2·L + S, where L is a lower bound on the length of JSON.stringify(container) and S
  // says whether it holds −0/NaN/±Infinity anywhere inside. Used to skip work that cannot change the output.
  const info = new WeakMap<object, number>();
  infoCache = info;
  // Only property values are ever looked up (emitEntries values, table and group columns); array elements are not
  // stored, which keeps the WeakMap small. A missing entry only means "compute it", never a different result.
  const walk = (x: unknown, depth: number, store: boolean): number => {
    if (x === null) return 8;
    const t = typeof x;
    if (t === "string") return ((x as string).length + 2) * 2;
    if (t === "number") return !Number.isFinite(x as number) || Object.is(x, -0) ? 3 : 2;
    if (t === "boolean") return x ? 8 : 10;
    if (depth > maxDepth) fail("AON_E_LIMIT_DEPTH", `input nesting exceeds ${maxDepth}`);
    if (t !== "object") fail("AON_E_UNSUPPORTED_VALUE", `unsupported value of type ${t}`);
    const o = x as object;
    for (let i = 0; i < stack.length; i++) if (stack[i] === o) fail("AON_E_CYCLE", "circular reference");
    stack.push(o);
    let has = 0;
    let len = 2;
    let count = 0;
    if (Array.isArray(o)) {
      for (let i = 0; i < o.length; i++) {
        keys.push(i);
        if (!(i in o)) fail("AON_E_UNSUPPORTED_VALUE", "sparse array hole");
        const c = walk(o[i], depth + 1, false);
        has |= c % 2;
        len += Math.floor(c / 2);
        count++;
        keys.pop();
      }
    } else if (isPlainObject(o)) {
      for (const k in o) {
        if (!Object.prototype.hasOwnProperty.call(o, k)) continue;
        const val = (o as Record<string, unknown>)[k];
        keys.push(k);
        if (val === undefined) fail("AON_E_UNSUPPORTED_VALUE", "undefined value (omit the key instead)");
        const c = walk(val, depth + 1, true);
        has |= c % 2;
        len += Math.floor(c / 2) + k.length + 3; // "key": (escapes only make it longer)
        count++;
        keys.pop();
      }
    } else {
      fail("AON_E_UNSUPPORTED_VALUE", `unsupported object (${Object.prototype.toString.call(o)}); convert it to plain data first`);
    }
    stack.pop();
    if (count > 1) len += count - 1; // commas
    const code = len * 2 + has;
    if (store) info.set(o, code);
    return code;
  };
  walk(v, 0, false);
}

/** Table-eligible: non-empty objects, consistent key order, not too sparse. */
type ColumnValues = Map<string, (AONValue | undefined)[]>;

/**
 * Table-eligible column order, or null. When `colVals` is given, it is filled with each column's value per row
 * (undefined = absent) during the same pass, so emitTable does not look every cell up again.
 */
function tableColumns(rows: readonly AONValue[], colVals?: ColumnValues): string[] | null {
  const n = rows.length;
  if (n === 0) return null;
  // One pass: Object.keys once per row. A key's position is fixed when first seen (it is the largest so far),
  // so checking "positions increase within each row" here is equivalent to checking against the final order.
  const keyLists: string[][] = new Array(n);
  for (let i = 0; i < n; i++) {
    const r = rows[i];
    if (!isPlainObject(r)) return null;
    const ks = Object.keys(r);
    if (ks.length === 0) return null;
    keyLists[i] = ks;
  }
  const objs = rows as AONObject[];
  const order: string[] = [];
  const pos = new Map<string, number>();
  const arrs: (AONValue | undefined)[][] = []; // column values by position (only when colVals is requested)
  const nestedCols = new Set<string>();
  let present = 0;
  for (let i = 0; i < n; i++) {
    const ks = keyLists[i]!;
    const r = objs[i]!;
    present += ks.length;
    let last = -1;
    for (const k of ks) {
      let p = pos.get(k);
      if (p === undefined) {
        p = order.length;
        pos.set(k, p);
        order.push(k);
        if (colVals) arrs.push(new Array<AONValue | undefined>(n).fill(undefined));
      }
      if (p < last) return null;
      last = p;
      const v = r[k]!; // own key from Object.keys, so this is the own value
      if (colVals) arrs[p]![i] = v;
      if (v !== null && typeof v === "object") nestedCols.add(k);
    }
  }
  if (present < 0.3 * n * order.length) return null;
  if (colVals) for (let j = 0; j < order.length; j++) colVals.set(order[j]!, arrs[j]!);
  // JSON cells use the JSON value model: a nested value holding −0/NaN/±Infinity cannot go into one.
  // Only columns that contain objects or arrays can hold such nested values.
  for (const c of nestedCols) {
    const vals = colVals?.get(c) ?? objs.map((r) => own(r, c));
    if (
      // cheapest test first: special numbers inside nested values are rare, so groupShape seldom runs here
      vals.some((v) => v !== undefined && !isPrimitive(v) && containsSpecialNumbers(v)) &&
      !groupShape(vals)
    )
      return null;
  }
  return order;
}

/**
 * Shape of a column group: ordered sub-keys, each a leaf (primitive in every row), a nested group, or —
 * only for top-level table groups — a sub-table of arrays of objects (ADR-016).
 */
type GroupShape = { key: string; sub?: GroupShape; table?: { spec: string; shape: SubShape } }[];
const MAX_GROUP_DEPTH = 8;

/**
 * Column-group shape when every value is a non-empty plain object with the same key order, and every
 * sub-value is primitive in all rows, itself a group (ADR-014), or — when `st` is given — a sub-table
 * (ADR-016). Without `st` (plain groups inside sub-tables, special-number checks) sub-tables are not allowed.
 */
function groupShape(vals: readonly (AONValue | undefined)[], st?: State, depth = 0): GroupShape | null {
  if (depth >= MAX_GROUP_DEPTH || vals.length === 0) return null;
  const first = vals[0];
  if (!isPlainObject(first)) return null;
  const keys = Object.keys(first);
  if (keys.length === 0) return null;
  const sig = keys.join("\u0000");
  if (!vals.every((v) => isPlainObject(v) && Object.keys(v).join("\u0000") === sig)) return null;
  const shape: GroupShape = [];
  for (const k of keys) {
    const child = vals.map((v) => own(v as AONObject, k));
    if (child.every((x) => isPrimitive(x))) {
      shape.push({ key: k });
      continue;
    }
    const sub = groupShape(child, st, depth + 1);
    if (sub) {
      shape.push({ key: k, sub });
      continue;
    }
    const table = st ? subtableShape(child, st, 1) : null;
    if (!table) return null;
    shape.push({ key: k, table });
  }
  return shape;
}

/** Spec text and per-row cell writers for a (possibly nested) column group; leaves use the normal codecs. */
function emitGroup(
  name: string,
  vals: readonly AONValue[],
  shape: GroupShape,
  st: State,
): { spec: string; cells: ((i: number) => string)[] } {
  const parts: string[] = [];
  const cells: ((i: number) => string)[] = [];
  for (const entry of shape) {
    const child = vals.map((v) => own(v as AONObject, entry.key)!);
    if (entry.sub) {
      const inner = emitGroup(entry.key, child, entry.sub, st);
      parts.push(inner.spec);
      appendAll(cells, inner.cells);
      continue;
    }
    if (entry.table) {
      const t = entry.table;
      parts.push(formatKey(entry.key) + t.spec);
      cells.push((i) => subtableCell(child[i], t.shape));
      continue;
    }
    const col = analyzeColumn(entry.key, child, { codecs: st.s.codecs, types: st.s.types, machine: st.s.machine, isOwnerId: false });
    if (col.nonCore) st.nonCore.add(col.nonCore);
    parts.push(col.spec);
    if (col.cellsAt) {
      const a = col.cellsAt;
      cells.push((i) => a[i]!);
    } else if (col.cell) {
      const f = col.cell;
      cells.push((i) => f(child[i]!));
    }
  }
  return { spec: `${formatKey(name)}{${parts.join(",")}}`, cells };
}

// ── sub-tables: arrays of objects inside a table cell (ADR-015) ──
type SubField =
  | { key: string; kind: "leaf"; typed: ((v: AONValue) => string) | null }
  | { key: string; kind: "group"; shape: GroupShape }
  | { key: string; kind: "sub"; sub: SubShape }
  | { key: string; kind: "json" };
type SubShape = SubField[];
const MAX_SUB_DEPTH = 6;

/**
 * Sub-table shape when every present value is an array of non-empty plain objects with a consistent key
 * order (the same eligibility as a top-level table). null and absent cells are allowed; empty arrays too.
 */
function subtableShape(vals: readonly (AONValue | undefined)[], st: State, depth = 0): { spec: string; shape: SubShape } | null {
  if (depth >= MAX_SUB_DEPTH) return null;
  const present = vals.filter((v) => v !== undefined && v !== null);
  if (present.length === 0 || !present.every((v) => Array.isArray(v))) return null;
  const elems = (present as AONValue[][]).flat();
  if (elems.length === 0) return null;
  const order = tableColumns(elems);
  if (!order) return null;
  const objs = elems as AONObject[];
  const shape: SubShape = [];
  const parts: string[] = [];
  for (const k of order) {
    const fv = objs.map((o) => own(o, k));
    if (fv.every((v) => isPrimitive(v))) {
      // Types only (uuid/decimal; uuid58/hex64 for machine): value codecs need a row index, which sub-rows lack.
      const col = analyzeColumn(k, fv, { codecs: false, types: st.s.types, machine: st.s.machine, isOwnerId: false });
      if (col.nonCore) st.nonCore.add(col.nonCore);
      const typed = col.spec !== formatKey(k) && col.cell ? col.cell : null;
      shape.push({ key: k, kind: "leaf", typed });
      parts.push(col.spec);
      continue;
    }
    const g = fv.every((v) => v !== undefined) ? groupShape(fv) : null;
    if (g) {
      shape.push({ key: k, kind: "group", shape: g });
      parts.push(groupSpecPlain(k, g));
      continue;
    }
    const sub = subtableShape(fv, st, depth + 1);
    if (sub) {
      shape.push({ key: k, kind: "sub", sub: sub.shape });
      parts.push(formatKey(k) + sub.spec);
      continue;
    }
    shape.push({ key: k, kind: "json" });
    parts.push(formatKey(k));
  }
  return { spec: `[]{${parts.join(",")}}`, shape }; // caller prepends the column key
}

/** Group spec without leaf codecs (used inside sub-tables). */
function groupSpecPlain(name: string, shape: GroupShape): string {
  return `${formatKey(name)}{${shape.map((e) => (e.sub ? groupSpecPlain(e.key, e.sub) : formatKey(e.key))).join(",")}}`;
}

function groupCellsPlain(v: AONObject, shape: GroupShape, out: string[]): void {
  for (const e of shape) {
    const x = own(v, e.key)!;
    if (e.sub) groupCellsPlain(x as AONObject, e.sub, out);
    else out.push(formatScalar(x, "sub"));
  }
}

/** One sub-table cell: `[f1,f2|f1,f2]`, `[]`, `null` or `~`. */
function subtableCell(v: AONValue | undefined, shape: SubShape): string {
  if (v === undefined) return "~";
  if (v === null) return "null";
  const rows = (v as AONObject[]).map((o) => {
    const cells: string[] = [];
    for (const f of shape) {
      const x = own(o, f.key);
      if (f.kind === "group") {
        groupCellsPlain(x as AONObject, f.shape, cells);
        continue;
      }
      if (x === undefined) cells.push("~");
      else if (f.kind === "sub") cells.push(subtableCell(x, f.sub));
      else if (f.kind === "leaf") cells.push(f.typed && typeof x === "string" ? f.typed(x) : formatScalar(x, "sub"));
      else cells.push(isPrimitive(x) ? formatScalar(x, "sub") : JSON.stringify(x));
    }
    return cells.join(",");
  });
  return `[${rows.join("|")}]`;
}

function emitTable(
  rows: AONObject[],
  cols: string[],
  head: string,
  rowDepth: number,
  st: State,
  tablePath: string,
  out: string[],
  colVals?: ColumnValues,
): void {
  const { s, plan } = st;
  const owner = s.refs && rows.length > 0 ? plan.owners.get(tablePath) : undefined;
  const fks = s.refs ? plan.fk.get(tablePath) : undefined;
  const specs: string[] = [];
  const cells: ((r: AONObject, i: number) => string)[] = [];

  if (owner && s.profile === "text") {
    if (s.machine) {
      specs.push(`@:${owner.prefix}=rows`);
      st.nonCore.add("rows");
    } else {
      specs.push(`@:${owner.prefix}`);
      cells.push((_, i) => `${owner.prefix}${i + 1}`);
    }
  }
  if (owner && s.profile === "context") st.registry[owner.prefix] = rows.map((r) => own(r, owner.idKey) as string);

  for (const c of cols) {
    const vals = colVals?.get(c) ?? rows.map((r) => own(r, c));
    if (owner && s.profile === "context" && c === owner.idKey) {
      specs.push(`${formatKey(c)}@:${owner.prefix}`);
      cells.push((_, i) => `${owner.prefix}${i + 1}`);
      continue;
    }
    const fk = fks?.get(c);
    if (fk) {
      specs.push(`${formatKey(c)}:ref(${fk.prefix})`);
      cells.push((_, i) => {
        const v = vals[i];
        return v === undefined ? "~" : v === null ? "null" : `${fk.prefix}${fk.index.get(v as string)}`;
      });
      continue;
    }
    if (vals.some((v) => v !== undefined && !isPrimitive(v))) {
      const sub = subtableShape(vals, st);
      if (sub) {
        specs.push(formatKey(c) + sub.spec);
        cells.push((_, i) => subtableCell(vals[i], sub.shape));
        continue;
      }
      const shape = groupShape(vals, st);
      if (shape) {
        const g = emitGroup(c, vals as AONValue[], shape, st);
        specs.push(g.spec);
        for (const f of g.cells) cells.push((_, i) => f(i));
      } else {
        specs.push(formatKey(c));
        cells.push((_, i) => {
          const v = vals[i];
          return v === undefined ? "~" : isPrimitive(v) ? formatScalar(v, "cell") : JSON.stringify(v);
        });
      }
      continue;
    }
    const col = analyzeColumn(c, vals, {
      codecs: s.codecs,
      types: s.types,
      machine: s.machine,
      isOwnerId: !!owner && s.profile === "text" && c === owner.idKey,
    });
    if (col.nonCore) st.nonCore.add(col.nonCore);
    specs.push(col.spec);
    if (col.cellsAt) {
      const a = col.cellsAt;
      cells.push((_, i) => a[i]!);
    } else if (col.cell) {
      const f = col.cell;
      cells.push((_, i) => {
        const v = vals[i];
        return v === undefined ? "~" : f(v);
      });
    }
  }
  out.push(`${head}@table(${rows.length})${specs.length ? " " + specs.join(",") : ""}`);
  if (cells.length) {
    const pad = indent(rowDepth);
    const m = cells.length;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i]!;
      let line = pad + cells[0]!(r, i);
      for (let j = 1; j < m; j++) line += "," + cells[j]!(r, i);
      out.push(line);
    }
  }
}

function emitArray(arr: AONValue[], head: string, depth: number, st: State, path: string, out: string[], rowDepth: number): void {
  const colVals: ColumnValues = new Map();
  const cols = tableColumns(arr, colVals);
  if (cols) return emitTable(arr as AONObject[], cols, head, rowDepth, st, path, out, colVals);
  if (arr.every((v) => isPrimitive(v))) {
    out.push(`${head}@list(${arr.length})${arr.length ? " " + arr.map((v) => formatScalar(v, "cell")).join(",") : ""}`);
    return;
  }
  out.push(`${head}@list(${arr.length})`);
  for (const item of arr) emitItem(item, depth + 1, st, out);
}

function emitItem(v: AONValue, d: number, st: State, out: string[]): void {
  const dash = indent(d) + "- ";
  if (isPrimitive(v)) return void out.push(dash + formatScalar(v, "item"));
  if (Array.isArray(v)) return emitArray(v, dash, d, st, "", out, d + 1);
  if (Object.keys(v).length === 0) return void out.push(dash + "{}");
  const sub: string[] = [];
  emitEntries(v as AONObject, d + 1, st, "", sub);
  sub[0] = dash + sub[0]!.slice((d + 1) * 2);
  appendAll(out, sub);
}

function emitEntries(o: AONObject, d: number, st: State, parentPath: string, out: string[]): void {
  for (const [k, v] of Object.entries(o)) {
    const head = `${indent(d)}${formatKey(k)}: `;
    const path = d === 0 && parentPath === "" ? k : `${parentPath}.${k}`;
    if (isPrimitive(v)) {
      out.push(head + formatScalar(v, "value"));
      continue;
    }
    if (!Array.isArray(v) && Object.keys(v).length === 0) {
      out.push(head + "{}");
      continue;
    }
    const lines: string[] = [];
    const keyedCols = !Array.isArray(v) && Object.keys(v).length >= 2 ? tableColumns(Object.values(v)) : null;
    if (keyedCols && !keyedCols.includes("@key")) {
      const rows = Object.entries(v as AONObject).map(([kk, r]) => ({ "@key": kk, ...(r as AONObject) }));
      emitTable(rows, ["@key", ...keyedCols], head, d, st, path, lines);
      lines[0] = lines[0]!.replace(/ "@key"(?=[,:= ]|$)/, " @key");
    } else if (Array.isArray(v)) {
      emitArray(v, head, d, st, path, lines, d);
    } else {
      lines.push(`${indent(d)}${formatKey(k)}:`);
      emitEntries(v as AONObject, d + 1, st, path, lines);
    }
    const carriesRefs = st.s.refs && (st.plan.owners.has(path) || st.plan.fk.has(path));
    if (st.s.jsonFallback && !carriesRefs && !containsSpecialNumbers(v)) {
      const aonLen = lines.reduce((a, l) => a + l.length + 1, 0);
      // Skip JSON.stringify when even a lower bound on its length shows @json cannot be shorter (same decision).
      const lb = infoCache?.get(v);
      const alt = lb !== undefined && head.length + 6 + Math.floor(lb / 2) + 1 >= aonLen ? "" : head + "@json " + JSON.stringify(v);
      if (alt && alt.length + 1 < aonLen) {
        out.push(alt);
        continue;
      }
    }
    appendAll(out, lines);
  }
}

/** −0, NaN and ±Infinity cannot be represented inside `@json` (JSON value model). */
// Filled by validateInput during its single pass: container → whether it holds −0/NaN/±Infinity anywhere inside.
let infoCache: WeakMap<object, number> | null = null;
function containsSpecialNumbers(v: AONValue): boolean {
  if (typeof v === "number") return !Number.isFinite(v) || Object.is(v, -0);
  if (v === null || typeof v !== "object") return false;
  const cached = infoCache?.get(v);
  if (cached !== undefined) return cached % 2 === 1;
  return Array.isArray(v) ? v.some(containsSpecialNumbers) : Object.values(v).some(containsSpecialNumbers);
}

function run(value: AONValue, s: Settings, maxDepth: number): { body: string[]; st: State } {
  validateInput(value, maxDepth);
  const st: State = { s, plan: s.refs ? planRefs(value, s.profile) : emptyPlan(), registry: {}, nonCore: new Set() };
  const body: string[] = [];
  if (isPlainObject(value) && Object.keys(value).length > 0) emitEntries(value as AONObject, 0, st, "", body);
  else if (Array.isArray(value)) emitArray(value, "", -1, st, "", body, 0);
  else body.push("@value " + (isPlainObject(value) ? "{}" : formatScalar(value, "value")));
  return { body, st };
}

const settingsFrom = (o: EncodeOptions, profile: "text" | "context", refs: boolean): Settings => ({
  profile,
  codecs: o.codecs ?? true,
  types: o.types ?? true,
  refs,
  jsonFallback: o.jsonFallback ?? true,
  machine: o.target === "machine",
});

const header = (nonCore: Set<string>, extra: string[] = []): string[] => {
  const params = [...extra];
  if (nonCore.size) params.push(`codecs=${[...nonCore].sort().join(",")}`);
  return params.length || nonCore.size ? [`@aon 0.1${params.length ? " " + params.join(" ") : ""}`] : [];
};

/**
 * Encodes a value as AON Text (self-contained, text profile).
 *
 * @example
 * encode({ users: [{ id: 1, name: "An", active: true }, { id: 2, name: "Binh", active: true }] })
 * // users: @table(2) id=seq(1,1),name,active=true
 * // An
 * // Binh
 */
export function encode(value: AONValue, options: EncodeOptions = {}): string {
  const { body, st } = run(value, settingsFrom(options, "text", options.refs ?? true), checkMaxDepth(options.maxDepth ?? 64));
  return joinOutput(header(st.nonCore), body);
}

/** out.push(...items) without spreading: spreading a very large array overflows the call stack. */
function appendAll<T>(out: T[], items: readonly T[]): void {
  for (let i = 0; i < items.length; i++) out.push(items[i]!);
}

/** header lines + body lines, newline-separated (without copying the body array). */
function joinOutput(h: string[], body: string[]): string {
  if (h.length === 0) return body.join("\n");
  return body.length ? h.join("\n") + "\n" + body.join("\n") : h.join("\n");
}

/**
 * Encodes with the context profile: owned uuid id columns move into a registry snapshot, the payload keeps
 * only aliases. Decoding requires the same registry (and scope) — without it the data is unrecoverable by design.
 */
export function encodeContext(value: AONValue, options: ContextEncodeOptions): ContextEncodeResult {
  if (!options?.scope?.tenant) throw new TypeError("encodeContext: options.scope.tenant is required");
  const { body, st } = run(value, settingsFrom(options, "context", true), checkMaxDepth(options.maxDepth ?? 64));
  const registry = createRegistry(st.registry, options.scope, options.registryId);
  const head = Object.keys(st.registry).length
    ? header(st.nonCore, ["profile=context", `registry=${registry.id}`, `rhash=${registry.hash}`])
    : header(st.nonCore);
  return { payload: joinOutput(head, body), registry };
}
