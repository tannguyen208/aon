# 22 — Open Questions, Critical Evaluation, Go/No-Go

## 1. Open technical questions
| # | Question | How to resolve | Task |
|---|---|---|---|
| Q1 | Do explicit alias labels (`C17` on each row) improve LLM accuracy enough to justify ~3 tokens per row? | ablation | AON-064 (E004) |
| Q2 | Does a ≤ 40-token format primer help when medium codecs are used? | ablation | AON-041 |
| Q3 | Do `seq` and constant columns confuse models on aggregation (e.g. "sum of distance")? | targeted questions | AON-007 |
| Q4 | How do tokens behave on Anthropic, Gemini and open-weight tokenizers? | E002 | AON-005 |
| Q5 | Do unindented, count-delimited rows hurt the model's sense of which rows belong to which table, compared with indented rows (which cost +1 token per row)? | ablation | AON-064 |
| Q6 | Streaming when the row count isn't known up front: `@table(*)` + `@end`, or chunked tables? | ADR in Phase 5 | AON-050 |
| Q7 | Do models misread `~` (absent) as a value? | eval | AON-041 |
| Q8 | Is a columnar layout better for aggregation tasks? | eval ablation | AON-041 |
| Q9 | Where is the crossover between absent cells (`~`) and block lists for near-uniform arrays? | E002 + eval | AON-005 |
| Q10 | Should session registries be serializable (signed snapshot blobs) for horizontal scaling without Redis? | design spike | Phase 7 |
| Q11 | Do `.aon` / `.aonc` and media type `text/aon` conflict with existing uses? | naming check | AON-009 |
| Q12 | Do models handle `%dec(…)` inline literals, or should typed values always use column types? | eval | AON-041 |
| Q13 | `@table(N)` vs a shorter header keyword: token cost vs readability | E004 | AON-064 |

## 2. Critical evaluation (the brief's 20 questions)
1. **Is a new grammar necessary?** Only a minimal one, and only to carry what JSON and CSV cannot: types, reversible references, declared counts and column codecs. Raw AON tables must match CSV cost (achieved in E001 after the grammar was tuned) [M].
2. **Could an optimization layer over JSON/CSV give the same benefits?** For token savings, largely yes: aliasing works for any format (E001 F5). For **exact reversibility and typed values, no**: preprocessing throws away the information needed to restore the original. That is why B is the fallback and C the bet.
3. **Genuinely differentiated:** reversible scoped references, typed exactness in LLM-readable text, an optimizer aware of AI complexity, bounded decoding with codec expansion limits, and a cost-per-correct-answer benchmark methodology.
4. **Copied from elsewhere:** header-row tables, dictionary/RLE/delta/sparse codecs, binary profiles, schema sharing, compression, value aliasing.
5. **Can AON beat the baselines when they get equivalent preprocessing?** Modestly on id-heavy data (−3% to −4% vs CSV); by a lot on constant- or sequence-heavy data (−66% on stations) [M, synthetic; accuracy not yet checked].
6. **Random UUID v4 / high-entropy data:** no codec helps except aliasing. Base-N encodings save ≤ 33% but hurt readability, so the optimizer must fall back to raw. Any gain comes from aliasing repeated ids or from the context profile [M].
7. **CPU cost of adaptive optimization:** FAST is O(N) with constant work per cell [T]. BALANCED/MAX are dominated by exact tokenization, so that is limited to ties [A]. Not yet measured.
8. **Real registry memory:** ~110–180 B per UUID entry with Map, ~24 B with the binary store [T]. AON-033 measures it.
9. **Grammar complexity for LLMs:** about 9 constructs beyond `key: value` (`@table(N)`, `@list(N)`, `- ` items, `@:P`, `@refs`, `:type`, `=codec`, `~`, `%lit`). Each is a potential accuracy cost. Unknown until E003/E004.
10. **Can extra reasoning cost cancel the token savings?** Yes, and it probably will for delta and RLE (arithmetic, counting) and for aliases used across turns. That is why cost per correct answer is the gate.
11. **Kept out of direct LLM input:** delta, many-run RLE, base-N UUIDs, binary, nested refs, and implicit labels unless the evaluation clears them.
12. **How recovery is guaranteed:** exact codec preconditions, encoder verify mode, property tests at 1e6 cases, hash-pinned registries, and hard errors (never partial results).
13. **Registry expiry or inconsistency:** a hard error with a diagnostic. Append-only session snapshots keep old aliases resolvable up to `maxSnapshots`.
14. **Random access limits:** serialized text without an index is O(bytes). Parsed data is O(1), except delta (O(checkpoint stride)) and rle/sparse (O(log)).
15. **Binary profile justified?** No. Use CBOR (ADR-006).
16. **Smallest useful MVP:** doc 03 §5.
17. **Results that justify continuing:** the doc 20 G0 criteria.
18. **Results that justify abandoning or redesigning:** a gain of ≤ 5% against preprocessed JSON/CSV everywhere **and** no demand for exactness → pivot to B. An accuracy loss > 2 pp from AON constructs that can't be removed → STOP the grammar.
19. **Future models and tokenizers:** the tokenizer is pluggable and the benchmarks can be re-run. The value case (reversibility, safety) does not depend only on today's vocabularies.
20. **Keeping complexity down:** a closed set of constructs, one package, no binary profile, no columnar layout, FAST by default, medium and high-complexity codecs behind evidence gates.

## 3. Go / No-Go recommendation
**GO for Phase 0 (2–3 weeks, research). NO-GO for Phases 1+ until G0 passes.**
- The case for reversible references and typed exactness is real, and checking it is cheap.
- The off-ramps are decided in advance by the doc 20 criteria, not by sunk cost: PIVOT to Architecture B (a reference/registry library that emits JSON or CSV), or STOP.
- Restate the 20–40% target as "**against CSV/compact JSON on constant-, sequence- or series-heavy data**". On id-heavy data, the honest expectation is CSV parity plus exactness. Larger savings there come from aliasing or the context profile, and they must be reported as preprocessing or registry savings.
