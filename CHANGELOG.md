# Changelog

Releases after `0.1.0-alpha.0` are documented in GitHub Releases, generated from Conventional Commit messages.

## 0.1.0-alpha.2
- Sub-tables: arrays of objects inside table cells, `items[]{sku,qty,price:decimal}` with cells like `[S1,2,10.50|S2,1,3.00]`, nestable (ADR-015). Order documents: −30% → −48% tokens vs compact JSON; org chart: −4% → −39%.

## 0.1.0-alpha.1
- Nested column groups (`shipping{method,address{city,country=VN}}`) with codecs on leaf columns (ADR-014). Order-document example: −21% → −30% tokens vs compact JSON. Manifests: −9% → −18%.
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
