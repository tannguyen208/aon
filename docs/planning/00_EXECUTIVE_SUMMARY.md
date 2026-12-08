# 00 — Executive Summary

Status: PLAN MODE · Version 0.2 · 2026-12-08 · Working name **AON** (naming risk in §6)

Labels used in all planning documents:
**[V]** verified fact (cited source) · **[M]** measured (reproducible experiment) · **[T]** theoretical property · **[A]** engineering assumption · **[P]** proposed target · **[Q]** unresolved question

## 1. The question
Can AON, a standalone text serialization format with an adaptive optimizer and reversible references, lower the **cost per correct answer** for AI systems enough to justify building it?

## 2. Short answer
**Conditional GO for Phase 0–1. A full release depends on gate G0.**

What the evidence says:
1. **Grammar details decide whether there is any gain at all.** In E001 the first draft table syntax (indented rows, `|` cells) cost **12% more** than CSV. With count-delimited, unindented rows and a `,` delimiter, an AON table matches CSV (+8 tokens of header). Every syntax choice must be measured. **[M]**
2. **Syntax-only codecs save little on id-heavy data.** Constant and dictionary codecs saved 3–4% against CSV. **[M]**
3. **Regular data compresses well.** `seq` plus constant columns saved 66% against CSV on survey-station data. Delta saved 60% on coordinates, but it is high-complexity for an LLM. **[M]**
4. **Random UUIDs dominate token cost** (~24 tokens per v4 UUID, ~71% of a users table). Aliasing saves 36% against CSV, but CSV with the same preprocessing saves the same. **[M]**
5. **AON's real differentiator is that its transformations are reversible and typed.** Hand-aliased JSON or CSV cannot be decoded back to the original. AON can, because aliases, types and codecs are part of the format, with scoped registries and bounded decoding.
6. **E002 (24 datasets, 6 tokenizers from 5 families, 0 round-trip failures, ADR-012/013 codecs):**
   - The default AI-safe `aon` uses **0.64–0.68×** the tokens of min(compact JSON, CSV) (geometric mean) and about **0.47×** compact JSON. It wins **23/24** datasets and ties on random hex.
   - `aon-max` reaches **0.48–0.54×** and wins **24/24**.
   - No dataset exceeds compact JSON + 1%. **[M]** The accuracy of the medium codecs is not yet measured, and Claude/Gemini tokenizers are not yet measured.
7. **Compact notations hurt when models must *write* them.** Tool-call accuracy dropped sharply when model output was compressed (arXiv:2605.29676). AON is an **input** format. Model output should be JSON validated against a schema. **[V]**

## 3. Recommended architecture (ADR-001)
**AON = a standalone, minimal text grammar + an adaptive optimizer + reversible references.**
- **AON Text v0.1** (doc 05): `key: value` objects; `key: @table(N) col:type,col=codec` tables with unindented, count-delimited rows; `@list(N)`; `@:P` alias labels; `~` for absent values; `%tag()` literals.
- **AON Context** adds an external, scoped, hash-pinned reference registry. Decoding without it is a compile-time type error and a runtime error.
- **AON Query** is an API and tool layer (projection, filtering, paging, exact-value tools), not a grammar.
- **AON Binary is rejected**. CBOR (RFC 8949) and Arrow already cover that need (ADR-006).

## 4. MVP (smallest useful product)
One package with `encode`, `decode` and `validate`. JSON data model plus `uuid`, `datetime`, `decimal`, `bigint` and `f64` specials. Tables with constant, sequence and self-contained reference columns. Request-local registry. Strict, resource-bounded decoder. FAST optimizer. Golden, property and fuzz tests. A benchmark harness that measures tokens **and** accuracy. See doc 03 §5.

## 5. Gates
| Gate | Requirement | Doc |
|---|---|---|
| G0 (end of Phase 0) | On ≥3 dataset categories, AON uses ≤ 0.90 × the tokens of the best of compact JSON or CSV **given equivalent preprocessing**, *or* matches them while adding exact reversibility. Accuracy must be non-inferior within 2 pp on ≥3 models. | 15, 20 |
| Kill / pivot | No token gain and no demand for reversibility → **drop the grammar** and ship AON as a reference/registry library that emits JSON or CSV (Architecture B). | 22, 04 |

## 6. Naming risk (unresolved, doc 02 §5)
- npm `aon` is taken.
- At least 4 GitHub projects already use "AON … Object Notation", 2 of them LLM-oriented, from Nov 2025.
- "Aon" is a large company's brand.

Keep AON as a codename and decide the name at G0. **[V]**

## 7. What can honestly be claimed today
- **Measured:** UUID token cost; that grammar choices change cost; codec savings on synthetic data. E001 used OpenAI tokenizers only, which undercount Claude tokens.
- **Unknown:** results on other tokenizers, comprehension accuracy, optimizer CPU cost, registry memory.
- **Never claim:** universal superiority, or savings from omitted fields or external registries credited to the syntax.

## 8. Document map
- 01 research · 02 competition · 03 PRD/MVP · 04 architecture · 05 spec · 06 grammar
- 07 data model · 08 codecs · 09 optimizer · 10 registry · 11 API · 12 performance · 13 AI
- 14 security · 15 benchmarks · 16 tests · 17 roadmap · 18 backlog · 19 risks · 20 acceptance · 21 release
- 22 open questions + critical evaluation + Go/No-Go
- `docs/adr/` ADR-001…010 · `AGENTS.md`
