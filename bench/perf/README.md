# Throughput benchmark

Compares AON `encode`/`decode` with native `JSON.stringify`/`JSON.parse` on the same data (doc 12).

```sh
npm run build                                 # the benchmark imports the built @aon-format/aon
node bench/perf/run.ts --runs 40 --warmup 10  # writes results.json + summary.md
node bench/perf/fingerprint.ts > before.txt   # encoder output hash per dataset; must not change in perf work
node --cpu-prof --cpu-prof-dir=prof bench/perf/profile.ts orders-nested 1000 encode 20
```

## Method
- **Interleaved rounds:** each round runs all four operations back to back, in rotating order, so CPU frequency, thermal state and GC pressure affect JSON and AON alike. Timing the operations one after another gave unstable ratios on laptops, e.g. the same `JSON.parse` measured 39 MB/s in one run and 275 MB/s in the next.
- **MB/s:** measured against the JSON size of the same data. The reported ratio is AON throughput as a share of native JSON.
- **Caveat:** numbers depend on the machine; `summary.md` records it. Native JSON is C++ inside V8, and AON is portable TypeScript (ADR-005).

## Status (2026-12-09, see summary.md)
- **Decode: about 37–41% of `JSON.parse`** (target ≥ 25%: met). Was about 12% before this work. The main gains came from:
  - plain property assignment, with `defineProperty` kept for keys that exist on `Object.prototype`;
  - a fast ISO formatter for datetime sequences (`toISOString` runs once per UTC day).
- **Encode: about 16–17% of `JSON.stringify`** (target ≥ 25%: **not met**). Was about 8% before this work. The main gains came from:
  - **Skipping `JSON.stringify` for `@json`:** the `@json` alternative is no longer stringified when a lower bound on its length, computed during input validation, already shows it cannot be shorter.
  - **Lazy checks:** sequence, `fmt` and foreign-key checks stop at the first mismatch.
  - **Fewer passes:** single-pass table analysis and reuse of formatted cells.
  - **Fast datetime formatting:** the same ISO formatter as decode.
- **Remaining cost:** the profile is now flat. Most time goes to per-column codec detection and per-cell quoting checks. Reaching 25% likely needs a column analysis that classifies each value once, plus cell writers without closures.
- **Bug found and fixed:** tables of about 120k+ rows threw `Maximum call stack size exceeded` (`push(...lines)`). A regression test now covers 300k rows.
