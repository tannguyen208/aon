# 09 — Adaptive Optimizer

## 1. Pipeline
```
value → IR walk (1 pass) → shape analysis (uniformity, key order, depth)
      → per-column stats (streaming, 1 pass) → candidate shortlist (rules)
      → cost estimate (heuristic tokens | exact tokenizer) → hard-constraint filter
      → choose min normalized cost → (verify mode) round-trip check → plan
```

## 2. Statistics collected (single pass, O(n·f), bounded memory)
| Stat | Structure | Bound |
|---|---|---|
| type histogram, null ratio, absent ratio | counters | O(1) |
| distinct count k | exact hash set up to `maxTrackDistinct` (default 256), then HyperLogLog-lite or a "many" flag | O(256) |
| run count r | counter (compare to previous) | O(1) |
| seq candidate | (a, d, still-valid flag) | O(1) |
| delta candidate | max \|Δ\| digits, common scale | O(1) |
| sparse candidate | modal value (from distinct set), non-modal count | O(1) |
| string length distribution | min/max/sum, log-bucket histogram | O(16) |
| uuid flag | regex match count (anchored, linear-time) | O(1) |
| FK candidate | for uuid/string columns, membership against id columns of other arrays (only BALANCED+) | O(k) |
| entropy | estimated from distinct ratio and length (no full Shannon calc in FAST) | O(1) |

## 3. Cost model
```
Cost(plan) = w_tok·T̂/T_ref + w_cpu·C/C_ref + w_mem·M/M_ref + w_reg·R/R_ref + w_ret·Q/Q_ref + w_err·E
```
- T̂: estimated tokens of the emitted text **plus** header, legend and directive overhead. T_ref: tokens of the plain AON plan (raw tables and JSON-model forms, no codecs). Every term is normalized against that plan, so the weights are unitless. Benchmarks also report compact JSON and CSV.
- E (expected error cost): a prior per codec complexity class (low 0, medium 1, high 3 units). It is multiplied by `aiExposure` (1 for `target:'llm'`, 0 for `target:'machine'`). The priors are **placeholders** until AI evaluation (AON-040) calibrates them from measured accuracy deltas.
- Default weights: `llm` {tok 1, cpu 0.05, mem 0.02, reg 0.1, ret 0, err 0.5}; `machine` {tok 0.3 (bytes proxy), cpu 0.4, mem 0.2, reg 0.1, err 0}.

**Hard constraints** (a filter, never weighed): exactness in lossless profiles, limits, the `codecs` allow-list, `aiSafe` (excludes high-complexity codecs unless `tools.decode` is available), determinism.

## 4. Token estimation
- `Tokenizer` interface: `{ id: string; count(text: string): number; }`.
- **Default (no dependency):** a heuristic estimator calibrated per character class (ASCII digits, hex runs, lowercase words, CJK, Vietnamese diacritics, punctuation). Calibration targets ±10% vs o200k on the benchmark corpus [P]. It reports `estimated: true` in stats.
- **Exact:** optional adapters (`@aon/tokenizer-tiktoken`, others if available). BALANCED counts exactly for the shortlisted top 2 candidates per column only when the estimates are within 15%. MAX counts exactly for all candidates.
- Never assume a universal chars-per-token ratio. The estimator is per-class and per-tokenizer.

## 5. Levels and budgets
| | FAST | BALANCED | MAX |
|---|---|---|---|
| passes | 1 stats pass + emit | stats + sample-based shortlist + exact check on ties | multi-candidate full eval, global alias/dict planning |
| candidates/column | ≤ 3 (rule-picked) | ≤ 5 | ≤ all enabled |
| exact tokenizer | never | ties only | always (if adapter) |
| FK detection | declared only | yes, sampled then verified | yes, exhaustive |
| default time budget | 5 ms + 0.5 µs/value [P] | 50 ms | 2 s |
| memory budget | ≤ 1.5× input IR | ≤ 3× | ≤ 8× |
| deterministic mode | work-unit budget (values scanned × candidates) | same | same |

When a budget runs out, the planner keeps the best plan verified so far, falling back to the plain raw/row plan. With `deterministic: true`, budgets are counted in **work units, not milliseconds**, so output never depends on machine speed.

Limits (options with defaults): `maxInputValues` 10M, `maxCandidates` per level, `maxDictEntries` 64, `maxTrackDistinct` 256, `maxExpansionRatio` (decoded values / text bytes) 1000 for the decoder, `maxOptimizationMs`.

## 6. Caching
`createEncoder({schemaCache})` caches plan *shapes* keyed by (shape hash, options) for repeated calls with the same structure, e.g. paginated API responses. Cached plans are re-verified against the new data's stats; if a precondition fails, the column falls back to a fresh decision. The cache is never shared across tenants unless explicitly configured.

## 7. Heuristic rules (FAST)
1. Column all-equal ⇒ const.
2. Int column, constant delta, n ≥ 3 ⇒ seq.
3. Column values ⊆ alias namespace ⇒ ref.
4. Everything else ⇒ raw. (dict, rle, sparse and delta are not considered in FAST.)
Cost: O(n·f) with constant work per cell. Target ≥ 25% of native `JSON.stringify` throughput [P] (AON-052 measures this).
