# 23 — Spec 1.0 readiness

**Status (2026-12-09): not ready.** AON stays at format 0.1 and package 0.x. This doc lists what must be true before the format is frozen as 1.0. After 1.0, any breaking change needs a new major version (AGENTS.md F3).

Legend: ✓ done · ◐ partly · ✗ not started.

## Gates
| # | Gate | Status | Evidence / what is missing |
|---|---|---|---|
| G1 | **Comprehension:** models answer at least as accurately from AON as from JSON on the pre-registered question set, and cost per correct answer is lower | ✗ | E003/E004 pilot is blocked on Gemini billing and quota (`bench/PREREG.md`). A smoke test (24 calls) answered 4/4 correctly from AON but used about 2× more thinking tokens. **This is the decisive gate.** |
| G2 | **Token savings measured with real tokenizers** | ✓ | E005: AON 0.636–0.677× of min(JSON compact, CSV) on 24 datasets, with 4 tokenizers plus Gemini `countTokens`. |
| G3 | **Grammar frozen:** every construct in doc 05/06 has an ADR, conformance fixtures, and no open format questions | ◐ | ADR-001…016 exist. Fixtures live in tests (E1–E51), not yet as a language-neutral `spec/fixtures` suite (JSON input, AON text, expected error code). |
| G4 | **Second independent implementation** passes the fixture suite | ✗ | Planned: a small Python decoder. Only then is the spec proven to be unambiguous. |
| G5 | **Security:** external review, all doc 14 limits implemented, long fuzzing in CI | ◐ | Internal review done (`docs/security/REVIEW-2026-12-09.md`, 5 findings fixed). All doc 14 decoder limits are implemented now. Open: an external review, encoder work budgets, a nightly fuzz job. |
| G6 | **Performance targets** (doc 12) | ◐ | Decode about 37–41% of `JSON.parse` (target ≥ 25% ✓). Encode about 16–17% of `JSON.stringify` (target ≥ 25% ✗). Small optimizations no longer move the number; reaching 25% needs a redesigned column analysis. |
| G7 | **Stable error codes and limits** documented in the spec | ◐ | Codes are stable (F4). `maxExpandedLength` was added in this cycle; limits may still change before 1.0. |
| G8 | **Versioning and compatibility policy** published: header negotiation, unknown-codec handling, MINOR vs MAJOR | ◐ | Rules exist in AGENTS.md F1–F4 and doc 05. They are not yet a standalone section of the spec. |
| G9 | **Tooling:** CLI, playground, docs site | ◐ | CLI exists (`packages/cli`, not yet published); playground and site are live. |
| G10 | **Real-world use:** at least 2 external users or integrations report results | ✗ | — |

## Order of work
1. **G1:** run the comprehension pilot. If AON costs more per correct answer, the format must change before 1.0, and freezing now would lock in a mistake.
2. **G3 + G4:** move the fixtures to `spec/fixtures` and write a second decoder.
3. **G5:** external review and the remaining limits.
4. **G6–G10** in parallel.
