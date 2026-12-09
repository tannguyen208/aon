# 18 — Task Backlog

Schema: every task has the fields required by the brief. Added fields: `owns` (paths the task may modify; used to avoid conflicts when agents run in parallel) and `parallel` (a group label: tasks in the same group with no dependency between them can run at the same time).
Priorities: P0 foundation · P1 initial release · P2 optimization · P3 optional · P4 research. Complexity: low / medium / high.

## Status as of 2026-12-09 (actual progress vs this plan)
The owner chose to ship a library alpha before gate G0 (note in docs/adr/README.md). Done so far:
- **Phase 0:** research (01/02), token studies E001, E002 and **E005** (library, 28 datasets, 6 tokenizers), seeded dataset generators, offline tokenizer adapters, AI evaluation harness with tests, PREREG draft.
- **Phase 1–2 (alpha scope):**
  - `@aon-format/aon` 0.1.0-alpha.5 on npm (encoder, strict bounded decoder, references, context profile, codecs, nested groups, sub-tables, sub-tables inside groups; decode ≈ 37–41% / encode ≈ 15–16% of native JSON throughput);
  - 180 library tests (spec examples, property, security, decoder mutation fuzzing) and 9 CLI tests;
  - CLI `packages/cli` (not yet published), internal security review (`docs/security/REVIEW-2026-12-09.md`), throughput benchmark `bench/perf`;
  - CI, Release through npm Trusted Publishing with provenance, GitHub Pages website and playground.
- **Not done yet:**
  - **E003 accuracy pilot and E004 grammar ablation (G0 evidence)**;
  - Claude token counts (Gemini done in E005);
  - encode throughput target (≥ 25%);
  - streaming (ADR-017 proposed), spec 1.0 (gates in doc 23), external security review.

## Parallel execution lanes
| Lane | Owns | Tasks |
|---|---|---|
| L-research | `research/`, `bench/` | 001–007, 064 |
| L-core | `packages/aon/src/{ir,limits,lexer,parser,decoder}` | 011–014, 018 |
| L-writer | `packages/aon/src/{writer,codecs}` | 015–017, 019 (writer side) |
| L-spec | `spec/` | 020 |
| L-test | `tests/` | 023–026 |
| L-registry | `packages/aon/src/registry` | 030, 031, 033 |
| L-opt | `packages/aon/src/{optimizer,tokenizer}` | 021, 037–040, 048 |
Shared files (`src/api/*`, `package.json`, `src/index.ts`) are owned by one integrator task per phase (022, 032, 039).

```yaml
# ───────────── Phase 0 ─────────────
- id: AON-001
  title: Verify competing formats and papers in full
  phase: 0
  priority: P0
  complexity: medium
  dependencies: []
  owns: [docs/planning/01_RESEARCH_REPORT.md, docs/planning/02_COMPETITIVE_ANALYSIS.md]
  parallel: P0-A
  description: Read arXiv 2603.03306 and 2605.29676 in full, plus the ASON and TRON specs. Turn [K]/unverified claims in 01/02 into [V] with citations, or remove them.
  deliverables: [updated 01/02 with a citation for every claim]
  acceptanceCriteria: [no claim marked unverified remains in the comparison matrix without a note]
  tests: [peer review checklist]
  risks: [paywalled or ambiguous results]
  status: done  # 2026-12-08: TRON/ASON/agentic-study facts verified (01); remaining: none for Phase 0
- id: AON-002
  title: Dataset generators (seeded) for all doc-15 categories
  phase: 0
  priority: P0
  complexity: medium
  dependencies: []
  owns: [bench/datasets/]
  parallel: P0-A
  description: TypeScript generators with --seed and --n for the 24 dataset categories. Output JSON plus a manifest with a sha256.
  deliverables: [bench/datasets/*/gen.ts, manifest.json]
  acceptanceCriteria: [same seed gives byte-identical output on Windows/Linux/macOS]
  tests: [determinism test in CI]
  risks: [unrealistic synthetic distributions]
  status: done  # 2026-12-08: bench/datasets, 24 generators, determinism tests
- id: AON-003
  title: Tokenizer access matrix
  phase: 0
  priority: P0
  complexity: low
  dependencies: []
  owns: [research/tokenizers.md]
  parallel: P0-A
  description: Find out how to count tokens for OpenAI (js-tiktoken), Anthropic (count-tokens API), Google (countTokens API) and open-weight models (HF tokenizer.json). Document terms, rate limits and cost.
  deliverables: [research/tokenizers.md, adapter stubs in bench/]
  acceptanceCriteria: [at least 3 tokenizer families runnable from the harness]
  tests: [smoke count on a fixed string per tokenizer]
  risks: [API terms forbid bulk counting]
  status: in-progress  # offline: o200k, cl100k, llama3, qwen2.5, mistral-nemo, deepseek-v3 done; Claude count_tokens adapter written, needs credentials; Gemini pending
- id: AON-004
  title: Pre-registration and eval budget
  phase: 0
  priority: P0
  complexity: low
  dependencies: [AON-002, AON-003]
  owns: [bench/PREREG.md]
  parallel: P0-B
  description: Freeze hypotheses, metrics, margins (2 pp), sample sizes, models and analysis code for E002/E003. Estimate API spend.
  deliverables: [bench/PREREG.md, budget table]
  acceptanceCriteria: [reviewed and committed before any E003 run]
  tests: []
  risks: [budget too small for statistical power]
  status: in-progress  # bench/PREREG.md drafted; needs model choice + budget, then freeze
- id: AON-005
  title: "E002: multi-tokenizer token study"
  phase: 0
  priority: P0
  complexity: medium
  dependencies: [AON-002, AON-003, AON-004]
  owns: [research/experiments/E002-*/]
  parallel: P0-C
  description: Extend E001 to all datasets (n=100, 1k) and ≥3 tokenizer families. Formats: JSON compact and pretty, CSV, YAML, the AON sketch, and JSON/CSV with equivalent preprocessing (e.g. aliasing).
  deliverables: [results JSON, README with tables generated from it]
  acceptanceCriteria: [every number reproducible with one command]
  tests: [rerun gives identical counts]
  risks: [hand-written AON sketch diverges from the final grammar; mitigate by writing the sketch emitter from doc 05]
  status: done  # 2026-12-08: research/experiments/E002-token-study (6 tokenizers, 0 round-trip failures)
- id: AON-006
  title: AI eval harness (pilot)
  phase: 0
  priority: P0
  complexity: high
  dependencies: [AON-002, AON-004]
  owns: [bench/ai-eval/]
  parallel: P0-C
  description: Programmatic question generation with code-computed ground truth, provider adapters, exact grading, McNemar plus bootstrap analysis, CPCA computation.
  deliverables: [bench/ai-eval harness, analysis notebook/script]
  acceptanceCriteria: [dry run on 50 items per format per model end-to-end]
  tests: [grader unit tests; ground truth checked against a second implementation]
  risks: [provider nondeterminism; rate limits]
  status: done  # 2026-12-08: bench/ai-eval harness + tests + mock dry run; real provider run = AON-007
- id: AON-007
  title: "E003: pilot AI evaluation"
  phase: 0
  priority: P0
  complexity: medium
  dependencies: [AON-005, AON-006]
  owns: [research/experiments/E003-*/]
  parallel: P0-D
  description: Run the pre-registered pilot (6 datasets × 3 models × ~2.5k paired items).
  deliverables: [results + report]
  acceptanceCriteria: [analysis exactly as pre-registered; deviations logged]
  tests: []
  risks: [cost overrun R7]
  status: pending
- id: AON-064
  title: "Grammar ablation study (E004)"
  phase: 0
  priority: P0
  complexity: medium
  dependencies: [AON-005, AON-006]
  owns: [research/experiments/E004-*/]
  parallel: P0-D
  description: Measure tokens AND AI accuracy for syntax alternatives before the grammar is frozen. Alternatives are row indentation (none vs 2 spaces), delimiter (`,` vs tab vs `|`), @table header wording (`@table(N)` vs alternatives), and alias labels (explicit vs implicit). Start from the E001 delimiter study (research/experiments/E001-token-feasibility/delim-results.txt).
  deliverables: [results JSON, report, ADR updates for any syntax change]
  acceptanceCriteria: [pre-registered analysis; each construct gets a keep/change verdict backed by token counts on ≥3 tokenizer families and accuracy on ≥3 models]
  tests: [rerun gives identical token counts]
  risks: [eval budget; small accuracy differences need large samples]
  status: pending
- id: AON-008
  title: G0 decision (ADR-011)
  phase: 0
  priority: P0
  complexity: low
  dependencies: [AON-007, AON-009, AON-064]
  owns: [docs/adr/ADR-011-g0-decision.md]
  parallel: P0-E
  description: Apply the gate criteria in doc 20. Decide GO (C), PIVOT (B) or STOP.
  deliverables: [ADR-011]
  acceptanceCriteria: [decision justified only by committed evidence]
  tests: []
  risks: [confirmation bias; mitigate with an independent reviewer]
  status: pending
- id: AON-009
  title: Naming and namespace decision
  phase: 0
  priority: P1
  complexity: low
  dependencies: []
  owns: [docs/adr/ADR-010-naming.md]
  parallel: P0-A
  description: Shortlist names. Check npm, GitHub, trademark (USPTO/EUIPO/WIPO), file extensions and domain.
  deliverables: [ADR-010 updated with a decision]
  acceptanceCriteria: [chosen name has a free npm scope and no known identical software mark]
  tests: []
  risks: [legal review needed]
  status: pending
# ───────────── Phase 1 ─────────────
- id: AON-010
  title: Repository scaffold
  phase: 1
  priority: P0
  complexity: low
  dependencies: [AON-008]
  owns: [package.json, pnpm-workspace.yaml, tsconfig*.json, .github/, packages/aon/package.json]
  parallel: P1-A
  description: pnpm workspace, TS strict, ESM, vitest, lint bans (eval/Function), bundle-size check, zero-dep check script, CI matrix.
  deliverables: [scaffold, CI green on an empty test]
  acceptanceCriteria: [CI runs typecheck/lint/test on Node 20/22/24]
  tests: [ci smoke]
  risks: []
  status: pending
- id: AON-011
  title: IR types, detection, exact and semantic equality
  phase: 1
  priority: P0
  complexity: medium
  dependencies: [AON-010]
  owns: [packages/aon/src/ir/]
  parallel: P1-B
  description: Implement doc 07 kinds, wrapper classes (AONDecimal, AONDateTime, AONUuid…), value classification, the ≡ and ≈ comparators, and cycle detection.
  deliverables: [ir module + tests]
  acceptanceCriteria: [all doc 07 §2 edge cases covered by tests]
  tests: [unit, property for equality reflexivity/symmetry]
  risks: [wrapper type ergonomics]
  status: pending
- id: AON-012
  title: Limits and guard
  phase: 1
  priority: P0
  complexity: low
  dependencies: [AON-011]
  owns: [packages/aon/src/limits/]
  parallel: P1-C
  description: Default limits (doc 14 §3), a guard object with counters, and AON_E_LIMIT_* errors. unsafeUnlimited flag.
  deliverables: [limits module]
  acceptanceCriteria: [every limit has a test that trips it]
  tests: [unit]
  risks: []
  status: pending
- id: AON-013
  title: Lexer / line splitter
  phase: 1
  priority: P0
  complexity: medium
  dependencies: [AON-012]
  owns: [packages/aon/src/lexer/]
  parallel: P1-C
  description: Comment stripping, indentation depth (doc 05 §2), line classification, maxLineLength, UTF-8 validation for Buffer input.
  deliverables: [lexer + tests]
  acceptanceCriteria: [passes the doc 05 §2 lexical fixtures (indentation, CR, tabs, comments, trailing spaces)]
  tests: [unit, fuzz entry]
  risks: [edge cases around tabs and blank lines inside tables]
  status: pending
- id: AON-014
  title: Parser (header, field specs, cells, typed literals)
  phase: 1
  priority: P0
  complexity: high
  dependencies: [AON-013]
  owns: [packages/aon/src/parser/]
  parallel: P1-D
  description: Iterative parser producing an AST per doc 05/06. Without an @aon header the document is AON 0.1 core. Rows are delimited by the declared @table(N) count. Syntax errors with line/column.
  deliverables: [parser + AST types]
  acceptanceCriteria: [all syntax-level invalid examples give the expected codes]
  tests: [unit, conformance, fuzz]
  risks: [grammar ambiguity found late → fix in spec via ADR]
  status: pending
- id: AON-015
  title: Writer (quoting, numbers, layout)
  phase: 1
  priority: P0
  complexity: medium
  dependencies: [AON-011]
  owns: [packages/aon/src/writer/]
  parallel: P1-C
  description: Plan → text. Quoting per doc 05 §3, canonical numbers (incl. -0), deterministic layout, chunked builder.
  deliverables: [writer]
  acceptanceCriteria: [canonical output is byte-identical across runs and platforms; every doc 05 valid example re-encodes to itself]
  tests: [unit, differential]
  risks: []
  status: pending
- id: AON-016
  title: Row (tabular) and const codecs
  phase: 1
  priority: P0
  complexity: medium
  dependencies: [AON-015]
  owns: [packages/aon/src/codecs/row.ts, packages/aon/src/codecs/const.ts]
  parallel: P1-D
  description: Codec interface (doc 04 §4), uniformity detection incl. key-order rule, absent-cell support, const column.
  deliverables: [codecs + tests]
  acceptanceCriteria: [E3, E4, E11 round-trip]
  tests: [unit, property]
  risks: []
  status: pending
- id: AON-017
  title: Seq codec (exact int/decimal)
  phase: 1
  priority: P0
  complexity: low
  dependencies: [AON-016]
  owns: [packages/aon/src/codecs/seq.ts]
  parallel: P1-E
  description: Exact verification, scaled-bigint decimals, overflow checks, lazy expand.
  deliverables: [seq codec]
  acceptanceCriteria: [E5, E35]
  tests: [unit, property (never applied to non-sequences)]
  risks: []
  status: pending
- id: AON-018
  title: Decoder + materializer
  phase: 1
  priority: P0
  complexity: high
  dependencies: [AON-014, AON-016]
  owns: [packages/aon/src/decoder/]
  parallel: P1-E
  description: Semantic validation pass before allocation, ColumnSource expansion, safe property assignment, duplicate-key detection.
  deliverables: [decoder]
  acceptanceCriteria: [doc 05 E22–E39 give the expected errors; E1–E21 decode exactly]
  tests: [unit, conformance, security]
  risks: [prototype pollution regressions]
  status: pending
- id: AON-019
  title: Typed columns and inline literals
  phase: 1
  priority: P0
  complexity: medium
  dependencies: [AON-014, AON-015]
  owns: [packages/aon/src/codecs/types/]
  parallel: P1-E
  description: Lexers and emitters for uuid, decimal, bigint, f64, datetime, date, binary. duration is P1.
  deliverables: [type modules]
  acceptanceCriteria: [E6, E7, E12, E13, E33, E36]
  tests: [unit, property per type]
  risks: [RFC 3339 edge cases]
  status: pending
- id: AON-020
  title: Conformance fixtures
  phase: 1
  priority: P0
  complexity: low
  dependencies: [AON-010]
  owns: [spec/]
  parallel: P1-B
  description: Convert doc 05 §11 examples to fixture files with expected JSON (typed via a tagged JSON convention) or expected error code. Include header-less core documents.
  deliverables: [spec/fixtures/**]
  acceptanceCriteria: [≥ 36 fixtures, a README describing the format]
  tests: [fixture runner]
  risks: []
  status: pending
- id: AON-021
  title: FAST optimizer (rules 1, 2, 4)
  phase: 1
  priority: P0
  complexity: medium
  dependencies: [AON-016, AON-017]
  owns: [packages/aon/src/optimizer/]
  parallel: P1-E
  description: Single-pass stats, rule-based selection, plan object, ColumnDecision stats.
  deliverables: [optimizer FAST]
  acceptanceCriteria: [never emits more tokens (heuristic) than the plain (no-codec) plan + 1%]
  tests: [unit, property]
  risks: []
  status: pending
- id: AON-022
  title: Public API v0 (encode, encodeDetailed, decode, validate) + errors
  phase: 1
  priority: P0
  complexity: medium
  dependencies: [AON-018, AON-019, AON-021]
  owns: [packages/aon/src/api/, packages/aon/src/index.ts]
  parallel: P1-F
  description: Option validation, discriminated unions, AONError, subpath exports.
  deliverables: [api]
  acceptanceCriteria: [type tests (tsd/expect-type) for invalid option combos]
  tests: [unit, type tests]
  risks: []
  status: pending
- id: AON-023
  title: Property-based round-trip suite
  phase: 1
  priority: P0
  complexity: medium
  dependencies: [AON-022]
  owns: [tests/property/]
  parallel: P1-G
  description: fast-check arbitraries for IR; exact round-trip; shrinking reports.
  deliverables: [suite]
  acceptanceCriteria: [1e6 cases clean nightly]
  tests: []
  risks: [arbitraries miss edge cases → seed with doc 07 table]
  status: pending
- id: AON-024
  title: Differential tests vs JSON
  phase: 1
  priority: P0
  complexity: low
  dependencies: [AON-022]
  owns: [tests/differential/]
  parallel: P1-G
  description: For JSON-model inputs, compare decode(encode(x)) with JSON.parse(JSON.stringify(x)) (semantic) and with x (exact). Add CSV round-trip checks for flat tables.
  deliverables: [suite]
  acceptanceCriteria: [0 mismatches]
  tests: []
  risks: [JSON engine differences in number formatting across runtimes]
  status: pending
- id: AON-025
  title: Fuzz harness
  phase: 1
  priority: P0
  complexity: medium
  dependencies: [AON-022, AON-020]
  owns: [tests/fuzz/]
  parallel: P1-G
  description: Grammar-aware mutation from fixtures; invariants per doc 16.
  deliverables: [harness, CI job]
  acceptanceCriteria: [10-min PR run, 8-h weekly run; no crash or hang]
  tests: []
  risks: []
  status: pending
- id: AON-026
  title: Security regression suite T1–T10, T17–T19
  phase: 1
  priority: P0
  complexity: medium
  dependencies: [AON-022]
  owns: [tests/security/]
  parallel: P1-G
  description: One or more tests per threat; prototype pollution canaries; bomb payloads; ReDoS timing.
  deliverables: [suite]
  acceptanceCriteria: [100% green; each threat id referenced]
  tests: []
  risks: []
  status: pending
- id: AON-027
  title: Phase 1 exit benchmark + report
  phase: 1
  priority: P0
  complexity: low
  dependencies: [AON-023, AON-024, AON-025, AON-026]
  owns: [bench/results/]
  parallel: P1-H
  description: S1 tokens and perf vs compact JSON, CSV and YAML on all datasets ≤ 10k.
  deliverables: [results + summary]
  acceptanceCriteria: [Phase 1 exit criteria in doc 17 evaluated honestly]
  tests: []
  risks: []
  status: pending
# ───────────── Phase 2 ─────────────
- id: AON-028
  title: Ref codec + alias parsing
  phase: 2
  priority: P0
  complexity: medium
  dependencies: [AON-027]
  owns: [packages/aon/src/codecs/ref.ts]
  parallel: P2-A
  description: ref(P) columns, alias grammar, resolution through a document-local namespace table.
  deliverables: [codec]
  acceptanceCriteria: [E8, E26, E27]
  tests: [unit, property]
  risks: []
  status: pending
- id: AON-029
  title: Alias labels and @refs legend
  phase: 2
  priority: P0
  complexity: medium
  dependencies: [AON-028]
  owns: [packages/aon/src/codecs/alias-label.ts, packages/aon/src/parser/refs.ts]
  parallel: P2-B
  description: The "@:P" first-field label, sequential label validation, legend blocks, redefinition error, explicit vs implicit labels.
  deliverables: [feature]
  acceptanceCriteria: [E8, E10, E28]
  tests: [unit, conformance]
  risks: []
  status: pending
- id: AON-030
  title: Request registry (Map impl) + snapshot hashing
  phase: 2
  priority: P0
  complexity: medium
  dependencies: [AON-011]
  owns: [packages/aon/src/registry/request.ts, packages/aon/src/registry/hash.ts]
  parallel: P2-A
  description: id→alias Map, alias→id array, canonical serialization, SHA-256 (WebCrypto subtle with a sync fallback in pure TS), scope object.
  deliverables: [registry]
  acceptanceCriteria: [O(1) ops; hash stable across platforms]
  tests: [unit, golden hash]
  risks: [sync SHA-256 in browsers needs a small pure-TS implementation]
  status: pending
- id: AON-031
  title: Session registry (append-only snapshots, TTL)
  phase: 2
  priority: P1
  complexity: medium
  dependencies: [AON-030]
  owns: [packages/aon/src/registry/session.ts]
  parallel: P2-B
  description: extend() returns a new snapshot; aliases stable; maxEntries/maxSnapshots/TTL; expiry diagnostics.
  deliverables: [session registry]
  acceptanceCriteria: [alias stability property holds across 1e4 random extends]
  tests: [property, unit]
  risks: []
  status: pending
- id: AON-032
  title: Context API (encodeContext/decodeContext) + scope checks
  phase: 2
  priority: P0
  complexity: medium
  dependencies: [AON-029, AON-030]
  owns: [packages/aon/src/api/context.ts, packages/aon/src/index.ts]
  parallel: P2-C
  description: Header registry/rhash, tenant/session/request checks, compile-time required registry, runtime rejection in decode().
  deliverables: [API]
  acceptanceCriteria: [E9, E29, E30; type tests]
  tests: [unit, security T11–T13]
  risks: []
  status: pending
- id: AON-033
  title: Registry memory and GC measurement
  phase: 2
  priority: P1
  complexity: low
  dependencies: [AON-030]
  owns: [bench/registry/]
  parallel: P2-C
  description: Measure bytes/entry and GC time for Map vs binary store at 1e3..1e6 UUIDs.
  deliverables: [results, doc 10 §3 updated with [M] numbers]
  acceptanceCriteria: [reproducible script]
  tests: []
  risks: []
  status: pending
- id: AON-034
  title: FAST rule 3 + declared FK typing
  phase: 2
  priority: P0
  complexity: low
  dependencies: [AON-028, AON-021]
  owns: [packages/aon/src/optimizer/rules/ref.ts]
  parallel: P2-C
  description: Use ref when declared types or options say so; self-contained aliasing when ids repeat ≥ 2.
  deliverables: [rule]
  acceptanceCriteria: [relational-fk tokens ≤ CSV+aliases + 2%]
  tests: [unit]
  risks: []
  status: pending
- id: AON-035
  title: Multi-turn alias eval (pilot)
  phase: 2
  priority: P1
  complexity: medium
  dependencies: [AON-032, AON-006]
  owns: [bench/ai-eval/multiturn/]
  parallel: P2-D
  description: Turn-3 questions referring to turn-1 aliases; cross-session rejection checks.
  deliverables: [results]
  acceptanceCriteria: [resolution accuracy ≥ baseline − 2 pp]
  tests: []
  risks: []
  status: pending
- id: AON-036
  title: Phase 2 exit (S2 benchmark)
  phase: 2
  priority: P0
  complexity: low
  dependencies: [AON-032, AON-033, AON-034, AON-035]
  owns: [bench/results/]
  parallel: P2-E
  description: S2 with all baselines given identical alias maps; registry bytes reported.
  deliverables: [report]
  acceptanceCriteria: [doc 17 Phase 2 acceptance evaluated]
  tests: []
  risks: []
  status: pending
# ───────────── Phase 3 ─────────────
- id: AON-037
  title: Statistics analyzer
  phase: 3
  priority: P1
  complexity: medium
  dependencies: [AON-036]
  owns: [packages/aon/src/optimizer/stats/]
  parallel: P3-A
  description: Single-pass column stats per doc 09 §2 with bounded memory.
  deliverables: [analyzer]
  acceptanceCriteria: [memory O(f·256) verified]
  tests: [unit, property]
  risks: []
  status: pending
- id: AON-038
  title: Cost model + normalization + hard constraints
  phase: 3
  priority: P1
  complexity: medium
  dependencies: [AON-037]
  owns: [packages/aon/src/optimizer/cost/]
  parallel: P3-B
  description: Normalized weighted cost, error priors, constraint filter, deterministic work-unit budgets.
  deliverables: [cost model]
  acceptanceCriteria: [deterministic output across machines (golden)]
  tests: [unit, golden]
  risks: [mis-calibrated priors before AON-042]
  status: pending
- id: AON-039
  title: BALANCED level + analyze/inspect APIs
  phase: 3
  priority: P1
  complexity: medium
  dependencies: [AON-038, AON-045, AON-046, AON-047]
  owns: [packages/aon/src/api/analyze.ts, packages/aon/src/index.ts]
  parallel: P3-D
  description: Shortlist + exact checks on ties; public analyze/inspect.
  deliverables: [API]
  acceptanceCriteria: [BALANCED ≥ 10% of JSON.stringify throughput; never worse than FAST tokens]
  tests: [unit, perf]
  risks: []
  status: pending
- id: AON-045
  title: Dictionary codec
  phase: 3
  priority: P2
  complexity: low
  dependencies: [AON-038]
  owns: [packages/aon/src/codecs/dict.ts]
  parallel: P3-C
  description: Local dict with overhead-aware gain; maxDictEntries.
  deliverables: [codec]
  acceptanceCriteria: [E18; chosen only when gain ≥ minGain]
  tests: [unit, property]
  risks: [low value (E001 F3)]
  status: pending
- id: AON-046
  title: RLE and sparse codecs
  phase: 3
  priority: P2
  complexity: medium
  dependencies: [AON-038]
  owns: [packages/aon/src/codecs/rle.ts, packages/aon/src/codecs/sparse.ts]
  parallel: P3-C
  description: Exact run/sparse detection; prefix-sum random access; expansion guards.
  deliverables: [codecs]
  acceptanceCriteria: [E15, E16, E24]
  tests: [unit, property, security]
  risks: []
  status: pending
- id: AON-047
  title: Delta codec (machine profile)
  phase: 3
  priority: P2
  complexity: medium
  dependencies: [AON-038]
  owns: [packages/aon/src/codecs/delta.ts]
  parallel: P3-C
  description: Scaled-bigint exact deltas, optional checkpoints, excluded from aiSafe.
  deliverables: [codec]
  acceptanceCriteria: [E17; never selected when target='llm' without tools.decode]
  tests: [unit, property]
  risks: []
  status: pending
# ───────────── Phase 4 ─────────────
- id: AON-040
  title: Tokenizer interface, heuristic estimator, adapters
  phase: 4
  priority: P1
  complexity: medium
  dependencies: [AON-039, AON-003]
  owns: [packages/aon/src/tokenizer/, adapters/tokenizer-*/]
  parallel: P4-A
  description: Interface; per-char-class heuristic calibrated on the corpus; tiktoken and HF adapters as separate packages.
  deliverables: [module + adapters]
  acceptanceCriteria: [heuristic within ±10% of o200k on the corpus]
  tests: [unit, calibration report]
  risks: [CJK/Vietnamese variance]
  status: pending
- id: AON-041
  title: Full AI eval suite + medium-codec CPCA gates
  phase: 4
  priority: P1
  complexity: high
  dependencies: [AON-040, AON-006]
  owns: [bench/ai-eval/]
  parallel: P4-B
  description: ≥5 models, all task types, codec ablations (seq, dict, sparse, implicit labels, primer on/off).
  deliverables: [report]
  acceptanceCriteria: [pre-registered analysis; per-codec CPCA verdict]
  tests: []
  risks: [cost]
  status: pending
- id: AON-042
  title: Calibrate error-cost priors
  phase: 4
  priority: P1
  complexity: low
  dependencies: [AON-041]
  owns: [packages/aon/src/optimizer/cost/priors.ts]
  parallel: P4-C
  description: Set per-codec E from measured accuracy deltas; document the provenance.
  deliverables: [priors + ADR]
  acceptanceCriteria: [priors trace to the results file]
  tests: [golden update]
  risks: []
  status: pending
- id: AON-043
  title: Query tools prototype (getRecord…aggregate)
  phase: 4
  priority: P2
  complexity: medium
  dependencies: [AON-032]
  owns: [packages/aon/src/query/]
  parallel: P4-A
  description: Scoped tools, JSON-AST predicates, pagination, size limits.
  deliverables: [aon/query subpath]
  acceptanceCriteria: [T10/T11 tests; no eval]
  tests: [unit, security]
  risks: []
  status: pending
- id: AON-044
  title: S8 tool-based benchmark
  phase: 4
  priority: P2
  complexity: medium
  dependencies: [AON-043, AON-041]
  owns: [bench/ai-eval/tools/]
  parallel: P4-C
  description: Tools vs inline vs RAG; charges tool schema/call/response tokens.
  deliverables: [crossover report]
  acceptanceCriteria: [crossover size identified per model]
  tests: []
  risks: []
  status: pending
- id: AON-048
  title: MAX level + global alias planning
  phase: 4
  priority: P2
  complexity: medium
  dependencies: [AON-042]
  owns: [packages/aon/src/optimizer/max/]
  parallel: P4-D
  description: Exhaustive candidates with exact tokens; global namespace planning across arrays.
  deliverables: [MAX]
  acceptanceCriteria: [MAX tokens ≤ BALANCED; within budget]
  tests: [unit, perf]
  risks: []
  status: pending
# ───────────── Phase 5 ─────────────
- id: AON-049
  title: Profiling report
  phase: 5
  priority: P1
  complexity: low
  dependencies: [AON-048]
  owns: [docs/perf/]
  parallel: P5-A
  description: CPU and heap profiles for encode/decode on the corpus; top bottlenecks.
  deliverables: [report]
  acceptanceCriteria: [bottlenecks ranked with evidence]
  tests: []
  risks: []
  status: pending
- id: AON-050
  title: Streaming encode/decode
  phase: 5
  priority: P2
  complexity: high
  dependencies: [AON-049]
  owns: [packages/aon/src/streaming/]
  parallel: P5-B
  description: Web Streams; row-block granularity; header-first constraints (counts known up front or block headers).
  deliverables: [streaming API]
  acceptanceCriteria: [equivalence with batch; every-byte chunk boundary tests]
  tests: [streaming suite]
  risks: [array counts unknown up front in streams → needs a block design ADR]
  status: pending
- id: AON-051
  title: Block index + lazy decode
  phase: 5
  priority: P2
  complexity: medium
  dependencies: [AON-049]
  owns: [packages/aon/src/decoder/lazy.ts]
  parallel: P5-B
  description: buildIndex(text), getRow/getField without full materialization.
  deliverables: [feature]
  acceptanceCriteria: [O(1) seek verified]
  tests: [unit, perf]
  risks: []
  status: pending
- id: AON-052
  title: Throughput optimization to targets
  phase: 5
  priority: P1
  complexity: medium
  dependencies: [AON-049]
  owns: [packages/aon/src/{writer,lexer,parser}]
  parallel: P5-C
  description: Apply profiling fixes; keep golden output unchanged.
  deliverables: [perf PRs]
  acceptanceCriteria: [doc 12 §7 targets or documented gaps]
  tests: [perf regression]
  risks: []
  status: pending
- id: AON-053
  title: Binary UUID registry
  phase: 5
  priority: P3
  complexity: medium
  dependencies: [AON-033]
  owns: [packages/aon/src/registry/binary.ts]
  parallel: P5-B
  description: Uint8Array store + open addressing index for process-local registries.
  deliverables: [impl]
  acceptanceCriteria: [≤ 32 B/entry measured at 1e6]
  tests: [unit, property vs Map impl]
  risks: []
  status: pending
- id: AON-054
  title: Concurrency and leak tests
  phase: 5
  priority: P1
  complexity: low
  dependencies: [AON-031]
  owns: [tests/concurrency/, tests/leak/]
  parallel: P5-A
  description: Worker-thread session registry tests; 1e5-cycle leak test.
  deliverables: [suites]
  acceptanceCriteria: [no leak > 1 MiB]
  tests: []
  risks: []
  status: pending
- id: AON-055
  title: Perf regression CI on dedicated runner
  phase: 5
  priority: P1
  complexity: low
  dependencies: [AON-052]
  owns: [.github/workflows/perf.yml]
  parallel: P5-D
  description: ±10% gate on the fixed corpus.
  deliverables: [workflow]
  acceptanceCriteria: [stable over 10 runs on main]
  tests: []
  risks: [runner noise]
  status: pending
# ───────────── Phase 6 ─────────────
- id: AON-056
  title: External security review
  phase: 6
  priority: P1
  complexity: medium
  dependencies: [AON-052]
  owns: [docs/security/]
  parallel: P6-A
  description: Third-party review of the parser/decoder/registry; fix findings.
  deliverables: [report, fixes]
  acceptanceCriteria: [no open high/critical findings]
  tests: [regression for each finding]
  risks: []
  status: pending
- id: AON-057
  title: Spec 1.0 (normative, standalone)
  phase: 6
  priority: P1
  complexity: medium
  dependencies: [AON-052]
  owns: [spec/SPEC.md]
  parallel: P6-A
  description: Merge doc 05/06 into a self-contained normative spec; conformance checklist.
  deliverables: [SPEC.md 1.0]
  acceptanceCriteria: [an independent implementer can pass the fixtures from the spec alone (dry review)]
  tests: [fixtures]
  risks: []
  status: pending
- id: AON-058
  title: CLI
  phase: 6
  priority: P1
  complexity: low
  dependencies: [AON-039]
  owns: [packages/cli/]
  parallel: P6-B
  description: "Commands: encode, decode, validate, inspect, analyze, compare, benchmark (calls the bench harness if installed)."
  deliverables: [cli]
  acceptanceCriteria: [snapshot tests per command]
  tests: [unit, e2e]
  risks: []
  status: pending
- id: AON-059
  title: Converters (JSON, CSV/TSV, YAML)
  phase: 6
  priority: P1
  complexity: low
  dependencies: [AON-039]
  owns: [packages/aon/src/convert/]
  parallel: P6-B
  description: JSON ⇄ AON, CSV/TSV ⇄ AON with explicit typing, YAML → AON (JSON-model subset).
  deliverables: [converters]
  acceptanceCriteria: [round-trip tests]
  tests: [unit]
  risks: []
  status: pending
- id: AON-060
  title: Documentation site
  phase: 6
  priority: P1
  complexity: medium
  dependencies: [AON-057]
  owns: [docs/site/]
  parallel: P6-C
  description: Getting started, spec, API, codecs, architecture, security, benchmarks, migration, best practices, troubleshooting, contributing.
  deliverables: [site]
  acceptanceCriteria: [every API documented with examples tested by doctest]
  tests: [doctest]
  risks: []
  status: pending
- id: AON-061
  title: Playground
  phase: 6
  priority: P3
  complexity: low
  dependencies: [AON-058]
  owns: [playground/]
  parallel: P6-C
  description: Browser page showing JSON ↔ AON ↔ CSV with token counts (heuristic + o200k).
  deliverables: [playground]
  acceptanceCriteria: [runs offline]
  tests: [e2e smoke]
  risks: []
  status: pending
- id: AON-062
  title: Public reproducible benchmark release
  phase: 6
  priority: P1
  complexity: medium
  dependencies: [AON-041, AON-052]
  owns: [bench/results/, docs/benchmarks.md]
  parallel: P6-C
  description: Full S1–S8 run at the release commit; including negative results.
  deliverables: [report]
  acceptanceCriteria: [one-command reproduction]
  tests: []
  risks: []
  status: pending
- id: AON-063
  title: Publish 1.0 (provenance, compatibility policy)
  phase: 6
  priority: P1
  complexity: low
  dependencies: [AON-056, AON-057, AON-060, AON-062, AON-009]
  owns: [CHANGELOG.md, .github/workflows/release.yml]
  parallel: P6-D
  description: npm provenance, 2FA, changesets, compatibility guarantees doc.
  deliverables: [release]
  acceptanceCriteria: [doc 20 release criteria checked]
  tests: [install smoke on all runtimes]
  risks: []
  status: pending
```
