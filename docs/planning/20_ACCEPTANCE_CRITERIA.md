# 20 — Acceptance Criteria

## 1. Hard criteria (release-blocking, pass/fail)
| ID | Criterion | Verification |
|---|---|---|
| H1 | 100% exact round-trip for supported values | property tests (1e6 cases) + conformance fixtures |
| H2 | Zero silent precision loss. Lossy paths exist only behind explicit options that say they are lossy | tests on unsafe ints, decimals, −0, NaN, datetimes |
| H3 | Zero network or database I/O in core (request-local mode) | static check: no `fetch`/`net`/`http` imports in `packages/aon`; runtime test with network disabled |
| H4 | Registry: id→alias average O(1), alias→id O(1) | microbenchmark slope test (1e3→1e6 stays flat within 2×) |
| H5 | Invalid references, a wrong registry or a wrong tenant are always rejected | E26–E30 + security suite |
| H6 | Adaptive fallback: output tokens ≤ the raw AON plan (plain tables / objects) + 1%, and ≤ compact JSON + 1%, on every dataset including high-entropy | S1 benchmark |
| H7 | Resource-bounded decoding: every doc 14 limit is enforced before allocation | security suite + fuzz |
| H8 | Deterministic mode is byte-identical across Node, Deno, Bun, browsers and operating systems | golden files in the CI matrix |
| H9 | Versioned spec with compatibility rules | spec/SPEC.md |
| H10 | 0 runtime dependencies; core ≤ 25 KB min+gz | CI checks |

## 2. Research targets [P] and how realistic they are
| Target | Realistic? | Evidence / reasoning |
|---|---|---|
| **Project goal: fewer tokens than every baseline format** on every dataset with exploitable structure; equal (≤ +1%) on incompressible data | **Met in tokens on synthetic data** (E002): default `aon` wins 23/24 vs min(compact JSON, CSV), geometric mean 0.64–0.68×; `aon-max` wins 24/24 (0.48–0.54×). Still open: real-world data, Claude/Gemini tokenizers, and accuracy of the medium codecs (E004) | E002 `summary.md` [M] |
| FAST encode ≥ 25% of `JSON.stringify` throughput | plausible for pure TypeScript against a native serializer [A]; to be measured | doc 12 |
| Decode ≥ 25% of `JSON.parse` throughput | plausible [A]: typed dispatch, no backtracking | doc 12 |
| AI accuracy loss ≤ 1 pp | **measurable only with ~10⁴ paired items per model.** Use 2 pp at G0 | doc 15 §5 |
| Lower cost per correct answer on selected production workloads | unknown; this is the central hypothesis | E003 |

Reporting rule: each target is reported as "met", "not met" or "not measured", with the cause. Never change the methodology after the fact to meet a target.

## 3. Gate criteria
**G0 (end of Phase 0): GO to Architecture C only if ALL of these hold:**
1. On ≥ 3 dataset categories and ≥ 2 tokenizer families, AON tokens ≤ 0.90 × min(compact JSON, CSV), with every baseline given the same format-independent preprocessing (aliasing, id removal). **Or:** AON matches those tokens while giving exact recovery the preprocessed baselines cannot, and integrators confirm they need it (≥ 2 interviews or issues).
2. Accuracy is non-inferior to the best baseline within a 2 pp margin (95% CI lower bound > −2 pp) on those categories, on ≥ 3 models.
3. On at least one category, the cost-per-correct-answer ratio AON/best-baseline is < 1.0, with a 95% CI that excludes 1.0.
4. The grammar ablation (E004) finds no AON construct that costs > 2 pp of accuracy without a cheaper alternative.

**PIVOT to B** if (1) fails but the aliasing/registry gains are confirmed for all formats. Ship the reference/registry library that emits JSON or CSV.
**STOP** if neither the aliasing case nor the exactness case is confirmed.

**G1 (end of Phase 4):** recommend the context profile for agents only if its S2/S7 cost per correct answer is below JSON+aliases and CSV+aliases on ≥ 2 models.

**Release 1.0:** H1–H10 met; the doc 15 public benchmark is published, including negative results; an external security review finds no open high or critical issues.
