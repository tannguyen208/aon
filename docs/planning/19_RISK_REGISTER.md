# 19 — Risk Register

L = likelihood, I = impact (1–5). Score = L×I.

| ID | Risk | L | I | Score | Mitigation | Owner task | Trigger / indicator |
|---|---|---|---|---|---|---|---|
| R1 | AON's gains disappear once JSON/CSV get equivalent preprocessing (E001 already hints at this) | 4 | 5 | 20 | G0 gate; pivot to Architecture B with no rewrite | AON-008 | E002: < 5% gain vs preprocessed CSV/JSON |
| R2 | Grammar choices (count-delimited unindented rows, `@` keywords, `%` literals) hurt LLM comprehension | 3 | 4 | 12 | E004 grammar ablation (tokens and accuracy) before the syntax is frozen; spec changes via ADR | AON-064 | accuracy delta < −2 pp for a construct |
| R3 | Directives and codecs reduce LLM accuracy (as reported for compact notations in agentic settings, arXiv:2605.29676) | 4 | 5 | 20 | aiSafe defaults (low complexity only); CPCA gates per codec; primer only when needed | AON-041 | accuracy delta < −2 pp |
| R4 | Name conflict / trademark | 4 | 3 | 12 | Codename until ADR-010; scoped npm; legal check | AON-009 | — |
| R5 | Optimizer CPU cost negates value in real-time APIs | 2 | 3 | 6 | FAST default with constant per-cell work; budgets | AON-052 | FAST < 25% of JSON.stringify |
| R6 | Registry misuse causes cross-tenant leaks in integrators' systems | 2 | 5 | 10 | mandatory tenant scope; rhash; "aliases ≠ auth" docs; tool-layer authorization hooks | AON-032 | security review findings |
| R7 | AI evaluation cost is too high for statistical power | 3 | 4 | 12 | pre-registered sample size; 2 pp margin at G0; cheaper models for breadth | AON-004 | budget overrun |
| R8 | Closed-model tokenizers are not available offline | 4 | 2 | 8 | API counting in the harness only; heuristic in the library | AON-003 | — |
| R9 | Synthetic datasets don't represent production data | 3 | 4 | 12 | real public datasets in Phase 4; integrator case studies | AON-041 | divergence between synthetic and real |
| R10 | Grammar ambiguity found late (e.g. `:` in field specs vs header terminator, quoted keys) | 2 | 4 | 8 | conformance fixtures + grammar fuzzing in Phase 1; spec changes via ADR | AON-014 | parser special cases growing |
| R11 | Scope creep (binary, query protocol, distributed registries) | 4 | 3 | 12 | phase gates; P3/P4 labels; ADR-006 | roadmap | — |
| R12 | Model and tokenizer changes erase today's token advantages | 3 | 3 | 9 | the tokenizer is pluggable; benchmarks re-run per model generation; the value case rests on reversibility and safety, not only tokens | AON-062 | new tokenizer release |
| R13 | Prompt caching makes the token savings less relevant (cached input billed at a discount) | 3 | 3 | 9 | count cached and uncached costs separately in CPCA; the stable-prefix layout benefits AON too | AON-041 | — |
| R14 | Low adoption against the entrenched JSON/CSV ecosystem | 4 | 3 | 12 | converters (JSON/CSV/YAML), drop-in `encode/decode`, published CPCA evidence | release | — |
| R15 | Delta/decimal exactness bugs → silent corruption | 2 | 5 | 10 | scaled-bigint arithmetic only; property tests; verify mode in CI | AON-047 | — |
