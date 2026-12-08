# Changelog

Releases after `0.1.0-alpha.0` are documented in GitHub Releases, generated from Conventional Commit messages.

## 0.1.0-alpha.0 — unreleased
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
