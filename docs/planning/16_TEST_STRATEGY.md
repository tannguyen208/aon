# 16 — Test Strategy

Tooling (dev only): `vitest`, `fast-check` (property), Jazzer.js or a custom `fast-check`-driven fuzzer, `yaml` plus a reference CSV parser (differential and conversion tests), `c8` coverage.

## 1. Test layers
| Layer | What | Where | Gate |
|---|---|---|---|
| Unit | each module, each codec's analyze/emit/expand, error codes | `packages/aon/src/**/*.test.ts` | 95% line, 90% branch on `parser`, `decoder`, `codecs`, `limits` |
| Conformance | `spec/fixtures/{valid,invalid,roundtrip}/*.aon` + `.json` expectations (≥ 36 from doc 05, growing) | `spec/` | 100% pass; fixtures are language-neutral so future SDKs share them |
| Round-trip property | `decode(encode(x)) ≡ x` for arbitrary IR values (custom arbitraries: deep nesting, unicode, specials, decimals, bigints, uniform and non-uniform arrays) | `tests/property` | 1e5 cases per PR, 1e6 nightly |
| Context round-trip | `decodeContext(p, reg) ≡ x` and decode with a wrong registry/tenant → error | `tests/property` | |
| Projection | `decode(encode(project(x,f))) ≡ project(x,f)` | `tests/property` | |
| Differential | For JSON-model inputs: `decode_AON(encode_AON(x)) ≈ JSON.parse(JSON.stringify(x))`. From Phase 6: a second, independently written, spec-driven reference decoder must agree on all fixtures and fuzz corpora | `tests/differential` | |
| Codec combination | pairwise combinations of codecs and types in one document (generated combinatorially) | `tests/combination` | |
| Golden files | encoder output byte-identical for corpus × options (determinism) | `tests/golden` | update only with an ADR when the format changes, or a reviewed snapshot update for non-format changes |
| Fuzz | random and mutated documents (grammar-aware mutator from fixtures); invariant: no crash, no hang > 100 ms/KB, no limit bypass, error code ∈ known set | `tests/fuzz` | 10 min per PR (CI), 8 h weekly |
| Security | doc 14 T1–T19 regression cases | `tests/security` | 100% |
| Cross-version | decode fixtures from every released format MINOR | `spec/fixtures/v0.x` | from v0.2 |
| Cross-runtime | Node 20/22/24, Deno, Bun, Chromium/Firefox (Playwright) | CI matrix | |
| Cross-language | future Python SDK runs the same `spec/fixtures` | Phase 7 | |
| Streaming | chunk boundaries at every byte offset for small docs; equivalence with non-streaming | Phase 5 | |
| Memory leak | 1e5 encode/decode cycles; retained heap growth < 1 MiB after GC | nightly | |
| Concurrency | session registry under concurrent `extend` (worker threads); snapshot immutability | Phase 5 | |
| Performance regression | doc 12 §6 | dedicated runner | ±10% |
| AI comprehension regression | small fixed eval (200 items × 2 models) on every format-affecting change | manual trigger / weekly | no drop beyond CI of the stored baseline |

## 2. CI quality gates (PR)
typecheck (strict) · lint (bans: `eval`, `new Function`, `obj[key]=` on parsed keys in decoder, `any` in public types) · unit + conformance + property(1e5) + security + 10-min fuzz · bundle size budget · no new runtime dependency (script check on `package.json`) · golden unchanged unless labeled `format-change` with an ADR link.
