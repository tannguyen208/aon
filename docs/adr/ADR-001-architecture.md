# ADR-001 — Architecture C: minimal standalone grammar + optimizer + reversible references
**Status:** Proposed, confirmed at G0 (ADR-011)

## Context
AON is an independent format. E001 showed:
- **Grammar details decide token cost.** A first draft cost 12% more than CSV. The tuned grammar matches CSV.
- **Syntax-only codecs gain 3–4%** on id-heavy data.
- **Aliasing gains ~36%**, but JSON and CSV get the same with preprocessing.
- **Regular data gains up to 66%** with seq/constant columns.

## Decision
Build AON as three parts:
1. A **minimal standalone text grammar** (doc 05) whose raw tables cost no more than CSV.
2. An **adaptive optimizer** that adds codecs only when they pay for themselves in tokens *and* AI risk.
3. **Reversible, scoped references** (self-contained or registry-backed).

## Alternatives considered
- A) Large feature-rich grammar: rejected (accuracy risk, small measured gain).
- B) A library that preprocesses data and emits JSON/CSV: kept as the fallback.
- D) JSON superset: rejected (+39% tokens vs CSV).
- E) Binary-first: rejected (LLMs need text).

## Advantages
Full control of the syntax, so every choice is measured. Differentiated on exactness and references. Can pivot to B without a rewrite.

## Disadvantages
A new syntax LLMs have never seen. Comprehension must be shown, not assumed.

## Consequences
The grammar ablation (E004) is a Phase 0 deliverable. Differential tests against JSON on JSON-model inputs.

## Validation requirements
G0 criteria (doc 20 §3).

## Conditions for reconsideration
G0 fails → switch to B or STOP. An ablation shows an AON construct costs > 2 pp of accuracy → redesign that construct.
