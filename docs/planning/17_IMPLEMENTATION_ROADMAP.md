# 17 — Implementation Roadmap

Time estimates are rough team-weeks for 1–2 engineers plus agents [A]. A phase starts only when the previous phase's exit criteria are met. Phase 0 is a **decision phase**: it can end the project or pivot it to Architecture B.

## Status as of 2026-12-09 (actual progress vs this plan)
The owner chose to ship a library alpha before gate G0 (note in docs/adr/README.md). Done so far:
- **Phase 0:** research (01/02), token studies E001, E002 and **E005** (library, 28 datasets, 6 tokenizers), seeded dataset generators, offline tokenizer adapters, AI evaluation harness with tests, PREREG draft.
- **Phase 1–2 (alpha scope):**
  - `@aon-format/aon` 0.1.0-alpha.4 on npm (encoder, strict bounded decoder, references, context profile, codecs, nested groups, sub-tables, sub-tables inside groups; decode ≈ 37–41% / encode ≈ 15–16% of native JSON throughput);
  - 169 tests (spec examples, property, security);
  - CI, Release through npm Trusted Publishing with provenance, GitHub Pages website and playground.
- **Not done yet:**
  - **E003 accuracy pilot and E004 grammar ablation (G0 evidence)**;
  - Claude/Gemini token counts;
  - performance benchmarks;
  - streaming, CLI, spec 1.0, external security review.

## Phase 0 — Research and feasibility (2–3 wk)
- **Objectives:** answer the G0 question with evidence. Pick the name.
- **Deliverables:** E002 (extended token study: 3+ tokenizer families, all datasets at 100/1k), E003 (pilot AI eval: 6 datasets × 3 models × ~2.5k items, AON sketch vs compact JSON vs CSV, each with and without equivalent preprocessing such as aliasing), E004 (grammar ablation: tokens and accuracy for syntax alternatives), naming report (ADR-010), dataset generators, PREREG.md.
- **Dependencies:** none.
- **Tasks:** AON-001…009.
- **Acceptance / exit:** G0 decision recorded in ADR-011 (GO to Phase 1 with Architecture C / PIVOT to B / STOP). Evidence committed.
- **Tests:** generator determinism (same seed ⇒ same bytes).
- **Risks:** API cost of evaluation (R7); tokenizer access for closed models (R8).

## Phase 1 — Minimal AON core (4–5 wk)
- **Objectives:** a strict, bounded, exact standalone text profile (doc 05).
- **Deliverables:** `packages/aon` with ir, limits, lexer, parser, writer, decoder; raw/row/const/seq; typed columns + inline literals (uuid, decimal, bigint, f64, datetime); absent cell; `encode/decode/validate`; conformance fixtures; FAST optimizer (rules 1, 2, 4).
- **Dependencies:** G0 = GO.
- **Tasks:** AON-010…027.
- **Acceptance:** all doc 05 examples pass; property round-trip 1e6 clean; differential tests vs JSON clean; security suite T1–T10, T17–T19 green; FAST encode ≥ 25% of `JSON.stringify` throughput on uniform-arrays 10k (or a documented gap with a profile).
- **Risks:** grammar choices hurt comprehension (R2). Mitigation: the E004 ablation runs before the syntax is frozen.

## Phase 2 — Reference engine (3 wk)
- **Objectives:** reversible aliasing; context profile.
- **Deliverables:** ref codec, alias labels, `@refs` legend, request registry (Map impl), session registry (append-only snapshots), `encodeContext/decodeContext`, scope and rhash checks, FAST rule 3, declared-type FK detection.
- **Dependencies:** Phase 1.
- **Tasks:** AON-028…036.
- **Acceptance:** S2 benchmark run (tokens) + resolution accuracy pilot ≥ JSON+aliases / CSV+aliases baseline − 2 pp; T11–T13 tests green; registry memory measured (AON-033).

## Phase 3 — Adaptive optimizer (3–4 wk)
- **Objectives:** BALANCED level; medium codecs behind evidence gates.
- **Deliverables:** stats analyzer, cost model, dict/rle/sparse/delta codecs, `analyze/inspect`, schema cache.
- **Dependencies:** Phase 2.
- **Tasks:** AON-037…039, AON-045…047.
- **Acceptance:** each new codec has a per-codec token gain report; AI-safe defaults are unchanged unless AON-041 passes; the optimizer never yields more tokens than the plain (no-codec) plan by > 1% (the fallback works).

## Phase 4 — AI optimization (3–4 wk)
- **Objectives:** calibrate the cost model with accuracy data; tokenizer adapters; MAX.
- **Deliverables:** tokenizer interface + heuristic + adapters, AI eval suite (full), error-cost priors calibrated, format primer, query tools prototype + S8 benchmark, MAX level.
- **Dependencies:** Phase 3.
- **Tasks:** AON-040…044, AON-048.
- **Acceptance:** CPCA reported for ≥ 5 models; heuristic estimator within ±10% of o200k on the corpus; G1 decision (ship the context profile as default for agents or not).

## Phase 5 — Performance engineering (2–3 wk)
- **Deliverables:** profiling report, streaming encode/decode, block index, lazy decode, binary UUID registry, concurrency tests, perf regression CI.
- **Tasks:** AON-049…055.
- **Acceptance:** doc 12 §7 targets met or gaps documented with the cause.

## Phase 6 — Production release 1.0 (3 wk)
- **Deliverables:** external security review, spec 1.0 (normative), CLI, docs site, playground, provenance publish, public reproducible benchmarks, compatibility policy.
- **Tasks:** AON-056…063.
- **Acceptance:** doc 20 release criteria all met.

## Phase 7 — Expansion (ongoing)
Python SDK (shares spec fixtures), Redis registry adapter, query protocol (MCP server), Rust/WASM only if a profiled ≥ 2× bottleneck exists, NestJS integration.

## Dependency graph (phases and critical tasks)
```
P0: 001,002,003 ─► 004(PREREG) ─► 005..007(E002/E003) ─► 008 G0 ─┐   009 naming ─┘
P1: 010 repo ─► 011 ir ─► 012 limits ─► 013 lexer ─► 014 parser ─► 018 decoder ─► 022 api ─► 027 exit
                     └─► 015 writer ─► 016 row/const ─► 017 seq ─┘   019 types ─┘  020 fixtures ─┘  021 FAST
                     (023 property, 024 differential, 025 fuzz, 026 security run in parallel after 014/015)
P2: 028 ref codec ─► 029 alias/legend ─► 030 request reg ─► 031 session reg ─► 032 context API ─► 036 exit
P3: 037 stats ─► 038 cost model ─► 045 dict | 046 rle/sparse | 047 delta ─► 039 BALANCED
P4: 040 tokenizer ─► 041 AI eval ─► 042 calibrate ─► 048 MAX ;  043 tools ─► 044 S8
P5/P6: profiling ─► streaming/index ─► release
```
