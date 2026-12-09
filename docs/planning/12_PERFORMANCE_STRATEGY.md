# 12 — Performance Strategy

## 1. Principles
1. Portable TypeScript first. **No WASM, native or SIMD before profiling shows a ≥2× gain on a named bottleneck** (ADR-005).
2. Measure against native `JSON.stringify`/`JSON.parse` and a pinned reference pure-JS CSV writer/parser, on identical data and hardware.
3. Optimize allocations before algorithms. In V8, GC pressure usually dominates text codecs [A].

## 2. Encoder techniques
- Single IR walk that collects stats and builds column views (arrays of references, not copies).
- Output through a chunked string builder (array of parts + one final `join`), not repeated `+=` across huge strings. Benchmark both: V8 ropes make `+=` competitive for small outputs [A].
- Quoting decisions use a precomputed 128-entry ASCII char-class table, with a fast path for safe ASCII strings (no regex per cell).
- Numbers: `String(n)` (shortest round-trip). Decimals and bigints are already strings.
- No per-cell closures. Codec emit loops are monomorphic.

## 3. Decoder techniques
- Line splitting by `indexOf('\n')` scanning. Cells are sliced lazily, and `substring` shares the parent buffer in V8 (sliced strings) [A].
- Iterative parser with an explicit stack (no recursion, so no stack-depth DoS).
- Cell parsing dispatches on the column's declared type (no trial-and-error parsing).
- `ColumnSource` for const/seq/rle/sparse: O(1)/O(r)/O(s) memory until materialization.
- Optional lazy materialization (`decodeLazy` → proxy-free accessor objects: `getRow(i)`, `getField(i, f)`). Phase 5, if profiling justifies it.

## 4. Random access (four distinct meanings)
| Kind | Supported | Cost |
|---|---|---|
| Serialized text, no index | Only by scanning to a header: O(bytes) | Row i of a block: O(bytes up to i) |
| Parsed data | Yes | O(1) per value (raw); O(log r) rle; O(log s) sparse; O(i) delta without checkpoints |
| Precomputed index (`buildIndex(text)` → line offsets per block) | Phase 5 | O(1) seek + O(row length) parse |
| External registry | Alias → id O(1) | Network cost only for distributed adapters (not core) |

## 5. Complexity summary
Encoder FAST: O(N) time (N = total primitive values), O(N) memory for IR references + O(f·256) stats.
Decoder: O(bytes + materialized values) time, O(materialized values) memory, bounded by limits.
Registry: see doc 10 §3.

## 6. Measurement plan
- Tooling: `tinybench` (dev dependency) or `mitata`. `--expose-gc` runs record heap before and after. `process.cpuUsage`. `performance.eventLoopUtilization`. `perf_hooks` GC observer for GC time.
- Report p50/p95/p99 over ≥ 30 runs after warm-up (≥ 5 runs or 1 s). Node version, CPU model, OS, power settings.
- Sizes: 10 … 1M records. 10M only for streaming and throughput tests.
- CI regression gate: fail if encode or decode throughput regresses > 10% vs the main baseline on the fixed corpus (median of 5, the same runner class). Mark the gate *advisory* on shared CI runners to avoid flakiness; enforce it on the dedicated runner.

## 6a. Measured status (2026-12-09, `bench/perf`, interleaved rounds)
- **Decode:** about 37–41% of `JSON.parse` [M]. Target met.
- **Encode:** about 16–17% of `JSON.stringify` [M]. Target **not met**.

Cause and next steps are in `bench/perf/README.md`. Encoder output stays byte-identical across performance changes (`bench/perf/fingerprint.ts`).

## 7. Targets [P]
| Metric | Target |
|---|---|
| FAST encode throughput | ≥ 25% of `JSON.stringify` (pure TS vs native C++); absolute MB/s reported |
| Decode throughput | ≥ 25% of `JSON.parse`; ≥ 100% of the reference JS CSV parser on flat tables |
| BALANCED encode | ≥ 10% of `JSON.stringify` (heavier analysis) |
| Peak decode memory | ≤ 1.3× JSON.parse result size |
| Core bundle | ≤ 25 KB min+gz, 0 deps |
| Cold import | ≤ 10 ms on Node 22 |
Realism: the FAST target is plausible because the extra work is constant per cell [T]. BALANCED with exact tokenization is tokenizer-bound (tiktoken JS encodes in roughly the low MB/s range [A, measure]), so the exact-count path must stay restricted to ties.
