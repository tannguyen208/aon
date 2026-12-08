// Deterministic PRNG + data helpers. Same seed ⇒ same output on every platform.
// Only integer math and Math.imul are used (no platform-dependent float functions in the core stream).

export interface Rng {
  next(): number; // [0, 1)
  int(min: number, max: number): number; // inclusive
  pick<T>(arr: readonly T[]): T;
  bool(pTrue: number): boolean;
  hex(n: number): string;
  uuid4(): string;
  uuid7(): string;
  weighted<T>(items: readonly T[], weights: readonly number[]): T;
}

export function createRng(seed: number): Rng {
  let s = seed >>> 0;
  let t7 = 1_765_000_000_000; // fixed epoch base (2025-12-06) so v7 output is seed-deterministic
  const next = (): number => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (min: number, max: number): number => min + Math.floor(next() * (max - min + 1));
  const hex = (n: number): string => {
    let o = "";
    for (let i = 0; i < n; i++) o += Math.floor(next() * 16).toString(16);
    return o;
  };
  const fmt = (h: string): string => `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
  const variant = (): string => "89ab"[Math.floor(next() * 4)]!;
  return {
    next,
    int,
    hex,
    pick: (arr) => arr[Math.floor(next() * arr.length)]!,
    bool: (p) => next() < p,
    uuid4: () => {
      const h = hex(32);
      return fmt(h.slice(0, 12) + "4" + h.slice(13, 16) + variant() + h.slice(17));
    },
    uuid7: () => {
      t7 += int(0, 50);
      const h = t7.toString(16).padStart(12, "0") + "7" + hex(3) + variant() + hex(15);
      return fmt(h);
    },
    weighted: (items, weights) => {
      const total = weights.reduce((a, b) => a + b, 0);
      let r = next() * total;
      for (let i = 0; i < items.length; i++) {
        r -= weights[i]!;
        if (r < 0) return items[i]!;
      }
      return items[items.length - 1]!;
    },
  };
}

/** Fixed-point decimal string with `scale` digits, from an integer number of minor units. */
export function fixed(minorUnits: number, scale: number): string {
  const neg = minorUnits < 0;
  const abs = Math.abs(minorUnits)
    .toString()
    .padStart(scale + 1, "0");
  const s = scale === 0 ? abs : `${abs.slice(0, -scale)}.${abs.slice(-scale)}`;
  return neg ? `-${s}` : s;
}

/** ISO-8601 UTC timestamp from epoch ms (integer arithmetic via Date in UTC is platform-stable). */
export function iso(ms: number, fractional = false): string {
  const s = new Date(ms).toISOString();
  return fractional ? s : s.replace(/\.\d{3}Z$/, "Z");
}
