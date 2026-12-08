# 15 — Benchmark Methodology

## 1. Integrity rules (also in AGENTS.md)
1. No fabricated numbers. Every number in docs or a README links to a results JSON produced by a committed script at a tagged commit.
2. Compare equal capabilities. Savings from omitted fields, external registries or projection are reported in **separate scenarios**, never credited to syntax.
3. Every baseline gets the **same preprocessing** when that preprocessing is format-independent (aliasing, projection, id removal).
4. Include all overhead: headers, legends, primers, tool schemas, registry bytes.
5. Methodology is frozen before results are seen (pre-registration file `bench/PREREG.md` per study). Deviations are documented.
6. Report negative results.

## 2. Scenarios
| S | Scenario | What is compared | Main metric |
|---|---|---|---|
| S1 | Self-contained text | AON Text vs JSON (pretty/compact), JSONL, CSV/TSV, YAML, Markdown | tokens, bytes, round-trip |
| S2 | External registry | AON Context vs JSON+aliases, CSV+aliases, YAML+aliases (all with identical alias maps; registry bytes reported) | tokens, registry bytes, resolution accuracy |
| S3 | Shared schema | AON with types vs JSON/CSV with a JSON Schema preamble vs Avro/Protobuf (bytes) | tokens, bytes |
| S4 | Projection | AON Query projection vs DB projection + compact JSON / CSV | tokens, accuracy |
| S5 | Storage | AON vs JSON+gzip/brotli/zstd, MessagePack, CBOR, Parquet, Arrow IPC | bytes, compressed bytes, encode/decode time |
| S6 | Network transport | as S5 + compressed transfer time model (bandwidth × size) | bytes, latency |
| S7 | Direct LLM input | S1/S2 formats in prompts | accuracy, CPCA |
| S8 | Tool-based access | AON Query tools vs inline AON / JSON vs RAG chunks | accuracy, CPCA incl. tool overhead |

## 3. Datasets (generated, seeded, `bench/datasets/<name>/gen.ts --seed --n`)
users-uuidv4 · users-uuidv7 · relational-fk (customers/orders/items) · ecommerce · nested-api (GitHub-like responses) · irregular-objects · uniform-arrays · logs · timeseries · iot-sensors · cad-xyz · civil-structures (stations, piers, elevations) · financial-decimals · sparse-arrays · boolean-heavy · enum-heavy · multilingual (vi/ja/en) · high-entropy-strings · long-text · binary · large-dict · knowledge-graph · adversarial (bombs, deep nesting, unicode) · multi-turn-agent.
Sizes: 10, 100, 1k, 10k, 100k, 1M, 10M. LLM scenarios use only sizes that fit the model context with 30% headroom. 100k+ is for S5/S6 and performance only.
Real-world sanity sets (licensed public data, e.g. open government datasets) are added in Phase 4 to check that synthetic results generalize.

## 4. Metrics
**System:** bytes, compressed bytes (gzip-9, brotli-11, zstd-19), header/legend/registry bytes, tokens per tokenizer, encode/decode throughput (MB/s, values/s), latency p50/p95/p99, peak and retained heap, CPU time, GC time, random-access latency, streaming throughput, concurrent req/s (autocannon on a reference HTTP handler), round-trip correctness, error rate, cold start, package size.
**AI:** retrieval, aggregation, filtering, relationship traversal, multi-hop reasoning, structured output validity (JSON output), reference resolution, tool-call success, retries, input/output tokens, latency, **CPCA**.

## 5. AI evaluation protocol
- Question generation is programmatic from the dataset, with ground truth computed by code. Types: exact lookup, count/filter, sum/avg, argmax, join via FK, multi-turn alias reuse.
- Models: ≥ 3 at G0 (one frontier closed model, one small/cheap closed model, one open-weight), ≥ 5 at release. Temperature 0 (or provider minimum), fixed system prompt per format with the format primer included and charged.
- Trials: every (question, format, model) at least 3 times; seeds recorded.
- Grading: exact match / numeric tolerance 0 for exact tasks; JSON schema validation for structured output. No LLM judges for exact tasks.
- Statistics: paired comparison on the same questions against compact JSON (primary baseline) and CSV (flat data). McNemar test for accuracy differences; bootstrap 95% CI (10k resamples) for accuracy delta and CPCA ratio; Holm correction across datasets.
- **Sample size realism:** a non-inferiority margin of 1 pp at ~80% accuracy needs on the order of 10⁴ paired items per model for 80% power [T, rough normal approximation]. G0 therefore uses a **2 pp** margin (~2.5k paired items per model). The 1 pp target applies only at release with the larger budget. Budgeting the API cost is task AON-004.
- Report: model id and date, tokenizer version, prompt templates, raw responses (gitignored but archived), hardware, library versions.

## 5a. Performance protocol
Same machine, AC power, no other load. Node LTS pinned. Warm-up ≥ 5 iterations. ≥ 30 measured iterations. Report the median and the full distribution. Run each format in a separate process to avoid JIT and GC cross-contamination.

## 6. Baseline implementations (pinned)
JSON (native), CSV (`papaparse` or a hand-rolled RFC 4180 writer), YAML (`yaml`), MessagePack (`@msgpack/msgpack`), CBOR (`cbor-x`), Protobuf (`protobufjs`), Avro (`avsc`), Parquet/Arrow (`apache-arrow`, `parquet-wasm`), compression (Node `zlib`, which includes zstd in Node ≥ 22.15/23.8 [K, verify]). These are **bench-only dev dependencies**, never core dependencies.

## 7. Outputs
`bench/results/<date>-<commit>/{config.json, raw/*.json, summary.md}` plus a generated HTML report. Only summary tables derived by script may be quoted elsewhere.
