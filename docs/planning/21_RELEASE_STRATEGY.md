# 21 — Release Strategy

## 1. Versioning
- **Library:** semver. 0.x during Phases 1–5 (breaking changes allowed, each listed in the changelog).
- **Format:** `@aon MAJOR.MINOR`, independent of the library version. The library declares which format versions it reads and writes.
- **Error codes:** part of the public contract from 1.0.

## 2. Channels
`0.1.0-alpha` (end of Phase 2, context profile experimental) → `0.x-beta` (Phase 4) → `1.0.0` (Phase 6). npm dist-tags `alpha`, `beta`, `latest`. Publishing uses changesets plus GitHub Actions with npm provenance, 2FA, and no local publishes.

## 3. Compatibility guarantees (from 1.0)
- A 1.x decoder reads every format 1.y with y ≤ its MINOR.
- An encoder writes the lowest format MINOR that can express the document. A newer MINOR is used only when its features are used, so old decoders keep working whenever possible.
- Deterministic output is stable within a library MINOR. A change in canonical output requires a MINOR bump and a changelog entry, because golden-based consumers may rely on bytes.
- Deprecations last at least one MINOR with a runtime warning (once per process).

## 4. Runtime and module support
ESM only (ADR-009); Node ≥ 20 LTS, Deno, Bun, evergreen browsers; `sideEffects: false`; types bundled. CommonJS: not shipped. Node ≥ 20.19/22.12 can `require()` ESM [K, verify]. Revisit if users ask.

## 5. License (trade-offs, not finalized)
| | MIT | Apache-2.0 |
|---|---|---|
| Simplicity | shortest, most familiar in the JS ecosystem | longer |
| Patent grant | none explicit | explicit patent license + retaliation |
| Compatibility | GPLv2-compatible | GPLv3-compatible, not GPLv2 |
| Ecosystem fit | the most common license in the JS ecosystem | common for specs and infrastructure |
**Recommendation:** Apache-2.0 for the spec text and code if patent clarity matters to corporate adopters. Otherwise MIT, for familiarity in the JS ecosystem. Decide in ADR-010 alongside the name, together with the copyright holder (individual vs company).

## 6. Communication rules
Release notes cite benchmark result files. No "X% better than JSON/CSV" headline unless S1 and S7 at the release commit support it for the named datasets and tokenizers. Always state the conditions.
