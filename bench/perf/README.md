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
- **Decode: about 31–35% of `JSON.parse`** (target ≥ 25%: met). The main gains came from:
  - assigning properties normally, with `defineProperty` only for `__proto__`;
  - removing a regex from the per-row datetime sequence.
- **Encode: about 10–11% of `JSON.stringify`** (target ≥ 25%: **not met**). The time is spread over:
  - table eligibility checks (`tableColumns`, called again for groups and sub-tables);
  - input validation;
  - codec detection per column (`fmt`, `cycle`, `prefix`);
  - building both the AON form and the `@json` alternative for every subtree.

  Next steps: single-pass column statistics, memoized table analysis, and a cheaper length estimate for the `@json` comparison.
