// Column codec selection. Every codec is chosen only after EXACT verification over all values — never
// inferred from samples (AGENTS.md prohibited pattern 3). Unverifiable columns fall back to raw cells.
import type { AONValue } from "../types.ts";
import { DECIMAL_RE, ISO_MS_RE, ISO_S_RE, formatKey, formatScalar, isUuid, isoFromMs } from "../shared/text.ts";
import { hexToBase64Url, uuidToBase58 } from "../shared/binary.ts";

export interface ColumnPlan {
  spec: string;
  /** undefined → the codec supplies every value (no cell) */
  cell?: (v: AONValue) => string;
  /** non-core feature names that must appear in the header `codecs=` list */
  nonCore?: string;
  /** precomputed cell text per row (every value present); used instead of `cell` to avoid formatting twice */
  cellsAt?: readonly string[];
}
export interface ColumnContext {
  codecs: boolean;
  types: boolean;
  machine: boolean;
  isOwnerId: boolean;
}

const stepText = (ms: number) => (ms % 1000 === 0 ? `${ms / 1000}s` : `${ms}ms`);
const seqArgs = (p: [number, number, number]) => `${p[0]},${p[1]}${p[2] > 1 ? "," + p[2] : ""}`;
const cellsLength = (cells: string[]) => cells.reduce((s, x) => s + x.length + 1, 0);

/** v_i = a + ⌊i/k⌋·d over all values; returns [a, d, k] or null. */
export function seqParams(nums: readonly number[]): [number, number, number] | null {
  return seqParamsBy(nums.length, (i) => nums[i]!);
}
/** seqParams over values produced on demand: stops at the first mismatch without computing the rest. */
function seqParamsBy(n: number, at: (i: number) => number): [number, number, number] | null {
  if (n < 3) return null;
  const a = at(0);
  let k = 1;
  let vk = 0;
  while (k < n && (vk = at(k)) === a) k++;
  if (k === n) return null;
  const d = vk - a;
  for (let i = 0; i < n; i++) if (at(i) !== a + Math.floor(i / k) * d) return null;
  if (!Number.isSafeInteger(a + Math.floor((n - 1) / k) * d)) return null;
  return [a, d, k];
}

const sameValue = (a: AONValue | undefined, b: AONValue | undefined) =>
  typeof a === "number" && typeof b === "number" ? Object.is(a, b) : a === b;

export function analyzeColumn(name: string, vals: readonly (AONValue | undefined)[], ctx: ColumnContext): ColumnPlan {
  const key = formatKey(name);
  const n = vals.length;
  const allPresent = vals.every((v) => v !== undefined);
  const raw: ColumnPlan = { spec: key, cell: (v) => formatScalar(v, "cell") };

  if (ctx.codecs && allPresent && n >= 2 && !ctx.isOwnerId) {
    const v0 = vals[0]!;
    if (vals.every((v) => sameValue(v, v0))) return { spec: `${key}=${formatScalar(v0, "spec")}` };

    if (vals.every((v) => Number.isSafeInteger(v) && !Object.is(v, -0))) {
      const p = seqParams(vals as number[]);
      if (p) return { spec: `${key}=seq(${seqArgs(p)})` };
    }

    if (vals.every((v) => typeof v === "string")) {
      const s = vals as string[];
      // Sequence test first (it stops at the first mismatch), then the format checks: same result, less work.
      const p = seqParamsBy(n, (i) => Date.parse(s[i]!));
      const withMs = p !== null && s.every((x) => ISO_MS_RE.test(x));
      if (p && (withMs || s.every((x) => ISO_S_RE.test(x)))) {
        if (s.every((x, i) => x === isoFromMs(p[0] + Math.floor(i / p[2]) * p[1], withMs)))
          return { spec: `${key}:datetime=seq(${s[0]},${stepText(p[1])}${p[2] > 1 ? "," + p[2] : ""})` };
      }
      for (let period = 2; period <= Math.min(64, Math.floor(n / 2)); period++) {
        if (s[period] !== s[0]) continue;
        if (s.every((x, i) => x === s[i % period]))
          return {
            spec: `${key}=cycle(${s
              .slice(0, period)
              .map((x) => formatScalar(x, "spec"))
              .join(",")})`,
          };
      }
      const fmt = fmtCodec(key, s);
      if (fmt) return fmt;
    }
  }

  const strs = vals.filter((v): v is string => typeof v === "string");
  const present = vals.filter((v) => v !== undefined && v !== null);
  const allStrings = strs.length > 0 && strs.length === present.length;
  let type = "";
  if (ctx.isOwnerId) type = "uuid";
  else if (ctx.types && allStrings) {
    if (strs.every(isUuid)) type = "uuid";
    else if (strs.every((v) => DECIMAL_RE.test(v))) type = "decimal";
  }

  if (ctx.machine && ctx.codecs && allPresent && n >= 3) {
    if (type === "decimal" && strs.length === n) {
      const scale = strs[0]!.split(".")[1]!.length;
      if (strs.every((x) => x.split(".")[1]!.length === scale)) {
        const ints = strs.map((x) => BigInt(x.replace(".", "")));
        const deltas = ints.slice(1).map((x, i) => (x - ints[i]!).toString());
        const spec = `${key}:decimal=delta(${strs[0]};${deltas.join(",")};0.${"0".repeat(scale - 1)}1)`;
        if (spec.length < cellsLength(strs)) return { spec, nonCore: "delta" };
      }
    }
    if (vals.every((v) => Number.isSafeInteger(v) && !Object.is(v, -0))) {
      const nums = vals as number[];
      const spec = `${key}=delta(${nums[0]};${nums
        .slice(1)
        .map((x, i) => x - nums[i]!)
        .join(",")};1)`;
      if (spec.length < cellsLength(nums.map(String))) return { spec, nonCore: "delta" };
    }
  }
  if (
    ctx.machine &&
    !type &&
    allStrings &&
    strs.length === n &&
    strs.every((v) => v.length >= 16 && v.length % 2 === 0 && /^[0-9a-f]+$/.test(v))
  )
    return { spec: `${key}:hex64`, cell: (v) => hexToBase64Url(v as string), nonCore: "hex64" };
  if (ctx.machine && type === "uuid" && !ctx.isOwnerId)
    return { spec: `${key}:uuid58`, cell: (v) => (v === null ? "null" : uuidToBase58(v as string)), nonCore: "uuid58" };
  if (type) return { spec: `${key}:${type}`, cell: (v) => (typeof v === "string" ? v : formatScalar(v, "cell")) };

  if (ctx.codecs && allStrings && strs.length === n && n >= 3) {
    let pre = strs[0]!;
    for (const x of strs) while (!x.startsWith(pre)) pre = pre.slice(0, -1);
    if (pre.length >= 4 && strs.every((x) => x.length > pre.length)) {
      const cells = strs.map((x) => formatScalar(x.slice(pre.length), "cell"));
      const plain = strs.map((x) => formatScalar(x, "cell"));
      if (cellsLength(cells) + pre.length + 12 < cellsLength(plain))
        return { spec: `${key} prefix=${JSON.stringify(pre)}`, cellsAt: cells };
      return { spec: key, cellsAt: plain }; // raw, reusing the cells already formatted for the comparison
    }
  }
  return raw;
}

/**
 * Necessary condition for fmt, from the first two values only. The final prefix/suffix (over all values) are a
 * prefix/suffix of the ones computed here, so the final middle of a contains this middle; if this middle is not
 * all digits, the final one cannot be either. Lets non-numeric columns (UUIDs, names) skip the full scan.
 */
function fmtPossible(a: string, b: string): boolean {
  let p = 0;
  while (p < a.length && p < b.length && a[p] === b[p]) p++;
  let q = 0;
  while (q < a.length - p && q < b.length - p && a[a.length - 1 - q] === b[b.length - 1 - q]) q++;
  for (let i = p; i < a.length - q; i++) {
    const c = a.charCodeAt(i);
    if (c < 48 || c > 57) return false;
  }
  return true;
}

/** prefix + (optionally zero-padded) integer seq + suffix, verified exactly. */
function fmtCodec(key: string, s: readonly string[]): ColumnPlan | null {
  if (!fmtPossible(s[0]!, s[1]!)) return null;
  let pre = s[0]!;
  let suf = s[0]!;
  for (const x of s) {
    while (!x.startsWith(pre)) pre = pre.slice(0, -1);
    while (!x.endsWith(suf)) suf = suf.slice(1);
  }
  while (/\d$/.test(pre)) pre = pre.slice(0, -1);
  while (/^\d/.test(suf)) suf = suf.slice(1);
  if (pre.includes("{") || pre.includes("}") || suf.includes("{") || suf.includes("}")) return null;
  // Cheap rejection first: the numeric middles must form a sequence, and that test stops at the first
  // mismatch. Every check below still runs on success, so the result is the same.
  if (!seqParamsBy(s.length, (i) => Number(s[i]!.slice(pre.length, s[i]!.length - suf.length)))) return null;
  const mids: string[] = new Array(s.length);
  for (let i = 0; i < s.length; i++) {
    const m = s[i]!.slice(pre.length, s[i]!.length - suf.length);
    if (!/^\d{1,15}$/.test(m)) return null; // stop at the first non-numeric middle
    mids[i] = m;
  }
  const width = mids[0]!.length;
  const padded = mids.every((m) => m.length === width) && mids.some((m) => m.length > 1 && m.startsWith("0"));
  if (!padded && !mids.every((m) => m === String(Number(m)))) return null;
  const p = seqParams(mids.map(Number));
  if (!p) return null;
  const render = (i: number) => {
    const v = String(p[0] + Math.floor(i / p[2]) * p[1]);
    return padded ? v.padStart(width, "0") : v;
  };
  if (!mids.every((m, i) => m === render(i))) return null;
  return { spec: `${key}=fmt(${JSON.stringify(pre + (padded ? `{:0${width}}` : "{}") + suf)},seq(${seqArgs(p)}))` };
}
