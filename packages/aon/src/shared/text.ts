// Lexical rules shared by encoder and decoder (doc 05 §3).
import type { AONValue } from "../types.ts";

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const DECIMAL_RE = /^-?(0|[1-9][0-9]*)\.[0-9]+$/;
export const NUMBER_RE = /^-?(0|[1-9][0-9]*)(\.[0-9]+)?([eE][+-]?[0-9]+)?$/;
export const NUMLIKE_RE = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;
export const BAREKEY_RE = /^[A-Za-z_][A-Za-z0-9_.-]*$/;
export const KEYENTRY_RE = /^("(?:[^"\\]|\\.)*"|[A-Za-z_][A-Za-z0-9_.-]*):( |$)/;
export const ISO_MS_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
export const ISO_S_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const CONTROL_RE = /[\u0000-\u001f\u007f]/;

/** "sub" = a cell inside a nested sub-table (ADR-015): `|`, brackets and braces are structural there too. */
export type Position = "value" | "cell" | "item" | "sub";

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
  Object.defineProperty(o, k, { value: v, enumerable: true, writable: true, configurable: true });
}
