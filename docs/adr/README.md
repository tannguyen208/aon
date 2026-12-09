# Architecture Decision Records

Each ADR has these sections: Status · Context · Decision · Alternatives considered · Advantages · Disadvantages · Consequences · Validation requirements · Conditions for reconsideration.
An ADR that affects the format needs a conformance fixture update. A breaking syntax change needs a new ADR (AGENTS.md F3).

| ADR | Title | Status |
|---|---|---|
| [001](ADR-001-architecture.md) | Architecture C: minimal standalone grammar + optimizer + reversible references | Proposed (confirm at G0) |
| [002](ADR-002-syntax.md) | Syntax: `@`-keyword blocks, count-delimited unindented rows, column specs, `%` literals | Proposed |
| [003](ADR-003-no-columnar.md) | No standalone columnar layout in v0.1 | Proposed |
| [004](ADR-004-equivalence.md) | Exact vs semantic equivalence; lexical decimals opt-in | Proposed |
| [005](ADR-005-typescript-first.md) | Portable TypeScript first; no WASM/native before profiling | Accepted |
| [006](ADR-006-no-binary.md) | No AON Binary profile; recommend CBOR | Accepted |
| [007](ADR-007-ai-safe-defaults.md) | AI-safe defaults exclude high-complexity codecs | Proposed |
| [008](ADR-008-single-package.md) | Single core package; avoid monorepo fragmentation | Accepted |
| [009](ADR-009-esm-only.md) | ESM-only distribution | Proposed |
| [010](ADR-010-naming-license.md) | Naming and license | Open |
| 011 | G0 decision | Pending (AON-008). Note: on 2026-12-08 the project owner chose to start the library alpha (`packages/aon` 0.1.0-alpha) before G0. The accuracy gates (E003/E004) still decide which codecs stay in the default `llm` target. |
| [012](ADR-012-json-escape-hatch.md) | `@json` escape hatch for irregular subtrees | Proposed (evidence: E002) |
| [013](ADR-013-codecs-and-max-profile.md) | Structure codecs + aon-max profile | Proposed (tokens: E002; accuracy pending) |
| [014](ADR-014-nested-column-groups.md) | Nested column groups with leaf codecs | Accepted (0.1.0-alpha.1) |
| [015](ADR-015-sub-tables.md) | Sub-tables: arrays of objects inside table cells | Accepted (0.1.0-alpha.2) |
| [016](ADR-016-sub-tables-in-groups.md) | Sub-tables inside column groups | Accepted (0.1.0-alpha.3) |
| [017](ADR-017-streaming.md) | Streaming encode and decode | Proposed (design only) |
