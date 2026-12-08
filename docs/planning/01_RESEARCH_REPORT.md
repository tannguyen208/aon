# 01 — Research Report

Labels: [V] verified with a cited source · [K] established knowledge of a public spec, not re-checked here (re-verify before citing publicly) · [M] measured · [A] assumption.

## 1. Sources
- Kutschka & Geiger, "Notation Matters: A Benchmark Study of Token-Optimized Formats in Agentic AI Systems", arXiv:2605.29676 (v2, 2026-06-17); code at github.com/lkutschka/notation-matters [V]
- TRON spec: https://github.com/tron-format/tron-format.github.io/blob/main/SPEC.md [V]
- ASON 2.0: https://github.com/ason-format/ason, https://ason-format.github.io/ason/docs.html [V]
- E001: `research/experiments/E001-token-feasibility/` [M]
- RFCs: 8259 (JSON), 4180 (CSV), 8949 (CBOR), 9562 (UUID v4/v7), 3339 (timestamps), 8785 (JCS) [K]

Still open for Phase 0: tokenizers for Anthropic, Gemini and open-weight models (E002), and the trademark and file-extension checks (AON-009).

## 2. Key findings
1. **Compressing model output hurts accuracy.** arXiv:2605.29676 tested five open-weight models on BFCL v4, MCPToolBench++, MCP-Universe and StableToolBench. It compressed either inputs only, or inputs and outputs. When the model had to *write* tool calls in compact notation, accuracy dropped sharply, and parallel-call categories collapsed to near zero for most model/format pairs. Input-only compression lost less. **→ AON is an input format. Model output stays JSON.** [V]
2. **Header and dictionary overhead can exceed the savings.** In the same study, TRON's per-batch class header *increased* tokens by up to 21% on BFCL non-live, where few objects repeat. ASON's own benchmark shows it losing to JSON on non-uniform data. **→ The optimizer must charge header, legend and dictionary costs, and fall back to raw.** [V]
3. **Reasoning mode helps with compact notations.** Turning thinking off on Qwen3-32B cost 6–8 pp. **→ Benchmarks must report reasoning settings.** [V]
4. **Wrapping compact notation inside "Thought/Action" tool-call text triggered the models' JSON habits** and adoption collapsed. **→ Keep AON in data positions, not inside tool-call syntax.** [V]
5. **No published accuracy data exists for UUID aliasing or for constant/sequence column codecs.** ASON has no accuracy evaluation, and TRON was only measured as a whole format. **→ These must be tested directly (E003, E004).** [V for the absence in these sources]
6. **Grammar choices have measurable token costs.** Row indentation costs 1 token per row. `|` costs 1 more token per row than `,` after hex cells. `, ` costs 1 more token per row than `,`. [M]
7. **UUIDs dominate token cost**: ~24 tokens per v4. Base85 saves ~1/3 per id; an alias saves ~87%. Shorter text is not always fewer tokens: for v7, base85 costs more than base58. [M]

## 3. Technology survey

### 3.1 Text formats
| Tech | Philosophy | AI readability | Streaming | Random access | Types beyond JSON | Notes |
|---|---|---|---|---|---|---|
| JSON (RFC 8259) | universal interchange | high; the format models write most reliably | NDJSON | needs a parse | none | duplicate keys undefined by the RFC; number precision implementation-defined [K] |
| JSONL / NDJSON | record stream | high | yes | per line | none | repeats keys on every line |
| CSV / TSV (RFC 4180) | flat tables | high for flat data | yes | per row | none (all strings) | no nesting or types; the cheapest baseline for uniform data [M] |
| YAML 1.2 | human config | medium; implicit typing pitfalls [K] | partial | no | tags | very large spec; unsafe loaders in the past [K] |
| XML | documents | verbose | SAX | XPath on DOM | XSD | XXE and entity-expansion attacks [K] |
| TOML | config | medium | no | no | datetime | not suited to large arrays |
| Markdown tables | display | high for small tables | no | no | none | no escaping standard |
| JSON5 / HJSON | hand-edited JSON | high | no | no | NaN/Inf (JSON5) | not token-optimized |
| TRON | JSON superset with class headers and positional constructors `Product(1,"W",19.99)` | evaluated only as a whole format [V] | ? | ? | none (JSON literals) | the header can cost more than it saves [V] |
| ASON 2.0 | `$def` value aliases, `&obj` structure references, `\|` rows | not evaluated [V] | ? | ? | none | claims lossless round-trip (untested); worse than JSON on non-uniform data [V] |

### 3.2 Binary formats (not LLM-readable; used for transport and storage comparison)
| Tech | Schema | Self-describing | Notable | Fit for AON |
|---|---|---|---|---|
| Protobuf | required | no | varints, field tags, clear evolution rules | model for doc 21's compatibility rules |
| MessagePack | no | yes | compact, ext types | baseline |
| CBOR (RFC 8949) | no | yes | tags for bignum, decimal, datetime, UUID (tag 37); deterministic encoding | **preferred if a binary form is ever needed** (ADR-006) |
| BSON | no | yes | larger than JSON for small documents | baseline |
| Avro | required | with a container header | schema resolution | baseline for the shared-schema scenario |
| FlatBuffers / Cap'n Proto | required | no | zero-copy random access | not relevant to LLM text |
| Smile / UBJSON | no | yes | binary JSON | optional baseline |

### 3.3 Columnar
Parquet (dictionary, RLE/bit-pack hybrid, delta, page statistics), Arrow (in-memory, zero-copy IPC), ORC and DuckDB show that **adaptive codec choice per column** works [K]. AON borrows the *selection logic*, not the binary layouts. For storage and analytics the recommendation remains Parquet or Arrow.

### 3.4 Compression
- **General-purpose** (gzip, Brotli, zstd, LZ4, Snappy): large byte savings but **zero token savings**, because the model reads decompressed text. They matter only for transport and storage. Benchmarks include JSON+zstd and JSON+Brotli so AON gets no credit for what compressors already give.
- **Lightweight codecs** (dictionary, RLE, delta, delta-of-delta, FOR, bit packing, varint, sparse, front coding, interning): only codecs that stay readable **without arithmetic** are low-risk for LLMs (doc 13 §3). Bit packing and varints are excluded from text.

### 3.5 AI optimization techniques
- **Prompt caching:** a deterministic, stable prefix (schema, dictionaries, legends) placed first can be billed at a discount [K; check per provider]. AON's deterministic mode and stable-header-first layout support this.
- **Structured outputs:** recommend JSON plus schema validation for model output (finding 1).
- **Tool retrieval, RAG and projection:** these often beat any serialization by not sending the data at all. AON Query must be benchmarked against "projection + compact JSON/CSV".
- **Semantic compression** (summarising) is lossy, so it is out of scope for lossless profiles.

## 4. Implications
1. Measure every grammar choice in tokens **and** accuracy (E004).
2. Put the effort into reversible references, typed exactness, the optimizer and bounded decoding.
3. Measure accuracy from Phase 0 onward.
4. Keep high-complexity codecs out of LLM-facing output by default (ADR-007).
5. Recommend JSON for model output.
