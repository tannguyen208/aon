// Statistics for paired format comparisons (doc 15 §5). Pure functions, unit-tested.
import { createRng } from "../lib/rng.ts";

/** Wilson score interval for a binomial proportion (95% by default). */
export function wilson(successes: number, n: number, z = 1.959964): [number, number] {
  if (n === 0) return [0, 1];
  const p = successes / n,
    d = 1 + (z * z) / n;
  const c = p + (z * z) / (2 * n),
    h = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return [(c - h) / d, (c + h) / d];
}

function logChoose(n: number, k: number): number {
  let s = 0;
  for (let i = 1; i <= k; i++) s += Math.log(n - k + i) - Math.log(i);
  return s;
}
/** Exact two-sided McNemar test on discordant pairs b (A right, B wrong) and c (A wrong, B right). */
export function mcnemarExact(b: number, c: number): number {
  const n = b + c;
  if (n === 0) return 1;
  const k = Math.min(b, c);
  let tail = 0;
  for (let i = 0; i <= k; i++) tail += Math.exp(logChoose(n, i) - n * Math.LN2);
  return Math.min(1, 2 * tail);
}

/** Paired bootstrap 95% CI of mean(a) − mean(b) over items (a[i], b[i] ∈ {0,1} or real). Deterministic seed. */
export function pairedBootstrapCI(a: number[], b: number[], resamples = 10_000, seed = 1): [number, number] {
  if (a.length !== b.length || a.length === 0) throw new Error("paired arrays must be equal and non-empty");
  const r = createRng(seed),
    n = a.length,
    diffs = a.map((x, i) => x - b[i]!),
    stats: number[] = [];
  for (let s = 0; s < resamples; s++) {
    let sum = 0;
    for (let i = 0; i < n; i++) sum += diffs[Math.floor(r.next() * n)]!;
    stats.push(sum / n);
  }
  stats.sort((x, y) => x - y);
  return [stats[Math.floor(0.025 * resamples)]!, stats[Math.ceil(0.975 * resamples) - 1]!];
}

/** Holm–Bonferroni adjusted p-values (same order as input). */
export function holm(p: number[]): number[] {
  const idx = p.map((v, i) => [v, i] as const).sort((x, y) => x[0] - y[0]);
  const out = new Array<number>(p.length);
  let running = 0;
  idx.forEach(([v, i], rank) => {
    running = Math.max(running, Math.min(1, v * (p.length - rank)));
    out[i] = running;
  });
  return out;
}

export interface Prices {
  inputPerMTok: number;
  outputPerMTok: number;
}
/** Cost per correct answer. Returns Infinity when nothing is correct. */
export function cpca(inputTokens: number, outputTokens: number, correct: number, prices: Prices): number {
  const cost = (inputTokens * prices.inputPerMTok + outputTokens * prices.outputPerMTok) / 1e6;
  return correct === 0 ? Infinity : cost / correct;
}
