// Lexical rules shared by encoder and decoder (doc 05 §3).
import type { AONValue } from "../types.ts";

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** Same as UUID_RE.test(s) (canonical lowercase uuid), without the regex engine: hot in column type detection. */
export function isUuid(s: string): boolean {
  if (s.length !== 36) return false;
  for (let i = 0; i < 36; i++) {
    const c = s.charCodeAt(i);
    if (i === 8 || i === 13 || i === 18 || i === 23) {
      if (c !== 45) return false;
    } else if (!((c >= 48 && c <= 57) || (c >= 97 && c <= 102))) return false;
  }
  return true;
}
export const DECIMAL_RE = /^-?(0|[1-9][0-9]*)\.[0-9]+$/;
export const NUMBER_RE = /^-?(0|[1-9][0-9]*)(\.[0-9]+)?([eE][+-]?[0-9]+)?$/;
export const NUMLIKE_RE = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;
export const BAREKEY_RE = /^[A-Za-z_][A-Za-z0-9_.-]*$/;
export const KEYENTRY_RE = /^("(?:[^"\\]|\\.)*"|[A-Za-z_][A-Za-z0-9_.-]*):( |$)/;
export const ISO_MS_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
export const ISO_S_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const CONTROL_RE = /[\u0000-\u001f\u007f]/;

/** "sub" = a cell inside a nested sub-table (ADR-015): `|`, brackets and braces are structural there too. */
/** Where a scalar is written. "spec": inside a table header (`=const`, `cycle(…)`), where brackets and quotes nest. */
export type Position = "value" | "cell" | "item" | "sub" | "spec";

export const isPlainObject = (v: unknown): v is Record<string, AONValue> =>
  typeof v === "object" &&
  v !== null &&
  !Array.isArray(v) &&
  (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);
/** Own-property read: never returns inherited members such as Object.prototype.constructor. */
export const own = (o: Record<string, AONValue>, k: string): AONValue | undefined =>
  Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined;
export const isPrimitive = (v: AONValue | undefined): v is null | boolean | number | string | undefined =>
  v === null || typeof v !== "object";

/** Quote a string when the bare form would be ambiguous in the given position. */
export function formatString(s: string, pos: Position, delim = ","): string {
  const c0 = s.charCodeAt(0);
  if ((c0 >= 97 && c0 <= 122) || (c0 >= 65 && c0 <= 90)) {
    // Fast path (most strings): an ASCII-letter start cannot be number-like, cannot start with whitespace,
    // a structural sigil or "- ", so only the remaining rules need checking. Same result as the full test below.
    const needs =
      s === "null" ||
      s === "true" ||
      s === "false" ||
      /\s$/.test(s) ||
      CONTROL_RE.test(s) ||
      (pos === "cell" && s.includes(delim)) ||
      (pos === "sub" && /[,|[\]{}"]/.test(s)) ||
      (pos === "spec" && /[,|()[\]{}"]/.test(s)) ||
      (pos === "item" && KEYENTRY_RE.test(s));
    return needs ? JSON.stringify(s) : s;
  }
  if (c0 >= 48 && c0 <= 57) {
    // Digit start: cannot be empty, a keyword, start with whitespace, a sigil or "-". Same result as below.
    const needs =
      NUMLIKE_RE.test(s) ||
      /\s$/.test(s) ||
      CONTROL_RE.test(s) ||
      (pos === "cell" && s.includes(delim)) ||
      (pos === "sub" && /[,|[\]{}"]/.test(s)) ||
      (pos === "spec" && /[,|()[\]{}"]/.test(s)) ||
      (pos === "item" && KEYENTRY_RE.test(s));
    return needs ? JSON.stringify(s) : s;
  }
  const needsQuotes =
    s === "" ||
    /^\s|\s$/.test(s) ||
    s === "null" ||
    s === "true" ||
    s === "false" ||
    NUMLIKE_RE.test(s) ||
    /^["@%~#[{]/.test(s) ||
    s === "-" ||
    s.startsWith("- ") ||
    CONTROL_RE.test(s) ||
    (pos === "cell" && s.includes(delim)) ||
    (pos === "sub" && /[,|[\]{}"]/.test(s)) ||
    (pos === "spec" && /[,|()[\]{}"]/.test(s)) ||
    (pos === "item" && KEYENTRY_RE.test(s));
  return needsQuotes ? JSON.stringify(s) : s;
}

export function formatNumber(n: number): string {
  if (Number.isNaN(n)) return "%f64(NaN)";
  if (n === Infinity) return "%f64(Inf)";
  if (n === -Infinity) return "%f64(-Inf)";
  return Object.is(n, -0) ? "-0" : String(n);
}

export function formatScalar(v: AONValue, pos: Position, delim = ","): string {
  if (v === null) return "null";
  if (typeof v === "boolean") return v ? "true" : "false";
  if (typeof v === "number") return formatNumber(v);
  return formatString(v as string, pos, delim);
}

export const formatKey = (k: string): string => (BAREKEY_RE.test(k) ? k : JSON.stringify(k));

/** Own-property assignment that never triggers setters (prototype-pollution safe, AGENTS.md §3). */
export function defineProp(o: Record<string, unknown>, k: string, v: unknown): void {
  // `o` is always a fresh `{}` from the decoder. Assignment can only hit a setter (or a read-only property) that
  // is inherited, i.e. one that exists on Object.prototype: "__proto__", or an accessor added by prototype
  // pollution elsewhere in the process. Those keys go through defineProperty; any other key cannot be
  // intercepted, and plain assignment is several times faster on the decode hot path.
  if (k in Object.prototype) Object.defineProperty(o, k, { value: v, enumerable: true, writable: true, configurable: true });
  else o[k] = v;
}

// ── fast ISO-8601 formatting for datetime sequences ──
// Same text as Date#toISOString (optionally without milliseconds), but toISOString runs only when the UTC day
// changes; the time of day is plain arithmetic. Non-integer or out-of-range input takes the original path,
// so it formats or throws exactly as before.
let isoDay = NaN;
let isoDayPrefix = "";
const pad2 = (n: number) => (n < 10 ? "0" : "") + n;
export function isoFromMs(ms: number, withMs: boolean): string {
  if (!Number.isInteger(ms) || Math.abs(ms) > 8.64e15) {
    const s = new Date(ms).toISOString();
    return withMs ? s : s.replace(/\.\d{3}Z$/, "Z");
  }
  const day = Math.floor(ms / 86400000);
  if (day !== isoDay) {
    const s = new Date(day * 86400000).toISOString();
    isoDayPrefix = s.slice(0, s.indexOf("T") + 1);
    isoDay = day;
  }
  let r = ms - day * 86400000;
  const h = Math.floor(r / 3600000);
  r -= h * 3600000;
  const m = Math.floor(r / 60000);
  r -= m * 60000;
  const sec = Math.floor(r / 1000);
  const frac = r - sec * 1000;
  const t = isoDayPrefix + pad2(h) + ":" + pad2(m) + ":" + pad2(sec);
  return withMs ? t + "." + (frac < 10 ? "00" : frac < 100 ? "0" : "") + frac + "Z" : t + "Z";
}
