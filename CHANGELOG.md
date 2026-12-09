# Changelog

Releases after `0.1.0-alpha.0` are documented in GitHub Releases, generated from Conventional Commit messages.

## Unreleased

## 0.1.0-alpha.4
- **Faster encoding** (geometric mean on `bench/perf`, encoder output unchanged byte for byte): about 15–16% of `JSON.stringify` throughput, up from about 10%.
- **Faster decoding of datetime sequences:** decode is now about 37–41% of `JSON.parse` overall.
- **Fix:** encoding a table with more than about 120k rows no longer throws `RangeError: Maximum call stack size exceeded`.
- **Hardening:** decoding never triggers a setter planted on `Object.prototype`. Keys that exist there are always defined with `Object.defineProperty`.

## 0.1.0-alpha.3
- Sub-tables inside column groups (`spec{template{spec{containers[]{…}}}}`, ADR-016). k8s-manifests goes from −18.1% to −58.5% tokens vs compact JSON (E005, n=1000, o200k).
- Faster decoding: about 31–35% of `JSON.parse` throughput (was about 12%; `bench/perf`). Properties are assigned normally, with `defineProperty` only for `__proto__`, and datetime sequences no longer run a regex per row. Encoding is slightly faster, at about 10–11% of `JSON.stringify` (target 25%, not met yet): single-pass table analysis, reuse of already formatted cells, and a cheaper cycle check. These changes leave encoder output unchanged byte for byte.

## 0.1.0-alpha.2
- Sub-tables: arrays of objects inside table cells, `items[]{sku,qty,price:decimal}` with cells like `[S1,2,10.50|S2,1,3.00]`, nestable (ADR-015). E005 at n=1000 vs compact JSON: orders-nested −47.3%, org-chart −38.8%.

## 0.1.0-alpha.1
- Nested column groups (`shipping{method,address{city,country=VN}}`) with codecs on leaf columns (ADR-014). E005 at n=1000 vs compact JSON: k8s-manifests −18.1%.
- First release published by GitHub Actions through npm Trusted Publishing (with provenance).

## 0.1.0-alpha.0
- First alpha of `@aon-format/aon`: `encode`, `decode`, `validate`, `encodeContext`, `decodeContext`, `createRegistry`, `verifyRegistry`.
- Format 0.1:
  - tables with declared counts;
  - column codecs: constant, seq, datetime seq, cycle, fmt, prefix;
  - typed uuid/decimal columns;
  - column groups, JSON cells, keyed tables and the `@json` escape hatch;
  - self-contained references and the context profile;
  - machine-target codecs: delta, uuid58, hex64, implicit labels;
  - decoder support for rle, sparse and dict.
- Strict decoder with stable error codes and resource limits.
