# 03 — Product Requirements

## 1. Problem
AI agents and LLM applications send structured data (records, relations, logs, series) into prompts and tool results. Today that means:
- **Token waste:** high-entropy identifiers (~24 tokens per UUID v4 [M]), repeated keys, constant columns, regular sequences.
- **Irreversible hand optimizations:** developers alias ids or drop columns by hand, which breaks exact recovery and causes reference mix-ups across turns or tenants.
- **Silent precision loss:** decimals, bigints, `-0` and timestamps are mangled by JSON number normalization (e.g. `-0 → 0`, unsafe integers rounded, `28.4400 → 28.44`).
- **No principled trade-off** between token savings and model accuracy.

## 2. Users
| Persona | Need |
|---|---|
| Agent / LLM-app engineer (primary) | Fewer prompt tokens with no loss of answer quality; safe references across turns |
| Platform / backend engineer | A drop-in encode/decode with strict validation, bounded resources, tenant isolation |
| Data / benchmark researcher | Reproducible cost-per-correct-answer comparisons |
| Security reviewer | A threat model, no code execution, limits on by default |

## 3. Goals (G) and non-goals (NG)
- **G1** Lossless round-trip within the AON data model (doc 07).
- **G2** Lower **cost per correct answer** than compact JSON / CSV on target workloads. Token reduction alone is not the goal.
- **G3** A standalone, LLM-readable text profile (doc 05). It falls back automatically to the plain plan (raw tables, JSON-model forms) when codecs don't pay off.
- **G4** Reversible, scoped references (self-contained and registry-backed).
- **G5** Resource-bounded, strict decoding by default.
- **G6** A simple API (`encode`/`decode`) with typed advanced options.
- **G7** A reproducible benchmark suite that includes accuracy.
- **NG1** Not a storage or analytics format (use Parquet/Arrow).
- **NG2** Not a binary wire format (use CBOR/MessagePack).
- **NG3** Not an LLM *output* format (recommend JSON + schema validation).
- **NG4** Not a prompt-injection defense.
- **NG5** No lossy or semantic compression in lossless profiles.
- **NG6** No mandatory network, database, Redis or registry service.

## 4. Functional requirements
| ID | Requirement | Priority | Phase |
|---|---|---|---|
| FR-01 | `encode(value, opts?) → string` for the JSON model plus AON extended types; plain output (no header, no codecs) when no extension is needed | P0 | 1 |
| FR-02 | `decode(text, opts?) → value`, strict by default, with stable error codes | P0 | 1 |
| FR-03 | `validate(text)` → diagnostics without materializing values | P1 | 1 |
| FR-04 | Typed extensions: uuid, datetime, date, duration, decimal, bigint, f64 specials, binary | P0 (uuid, decimal, bigint, f64) / P1 (rest) | 1–2 |
| FR-05 | Constant column (`@all`) and sequence column (`@seq`) codecs | P0 | 1 |
| FR-06 | Self-contained reference aliasing (`@refs` legend + alias cells) | P0 | 2 |
| FR-07 | Context profile with external registry, hash-pinned; refuses to decode without a match | P0 | 2 |
| FR-08 | Dictionary, sparse, RLE codecs | P1 | 3 |
| FR-09 | Delta codec (machine profile only by default) | P2 | 3 |
| FR-10 | FAST and BALANCED optimizer; MAX later | P0 / P1 / P2 | 1 / 3 / 4 |
| FR-11 | Pluggable tokenizer interface; heuristic default with no dependency | P1 | 4 |
| FR-12 | `analyze`, `inspect`, `compare`, `estimate` | P1 | 3–4 |
| FR-13 | Streaming encode and decode (row-block granularity) | P2 | 5 |
| FR-14 | CLI | P1 | 6 |
| FR-15 | Query and tool layer (projection, getRecord, resolveReference…) | P2 | 4 / 7 |
| FR-16 | JSON ⇄ AON, CSV/TSV ⇄ AON, YAML → AON conversion | P1 | 6 |

## 5. MVP definition (smallest production-ready slice)
**In:** FR-01…07 and FR-10 (FAST); the full threat-model limits from doc 14; FR-03; golden, property and fuzz tests; benchmark harness with tokens and accuracy on 6 datasets × 3 models.
**Out:** dictionary, RLE, delta, sparse, streaming, MAX, query layer, CLI polish, binary.
**Why this cut:** E001 shows the reference engine and typed exactness carry the value. Syntax codecs beyond constant and sequence give small returns (F3) and would add LLM-complexity risk.

## 6. Non-functional requirements
| ID | Requirement | Target type |
|---|---|---|
| NFR-01 | 100% round-trip on supported values (property tests ≥1e6 cases per release) | hard |
| NFR-02 | Zero silent precision loss; any coercion needs an explicit option | hard |
| NFR-03 | Decoder memory ≤ `maxDecodedBytes` (default 64 MiB); expansions checked **before** allocation | hard |
| NFR-04 | No eval, `Function`, dynamic import, or regex built from document content | hard |
| NFR-05 | FAST encode throughput ≥ 25% of native `JSON.stringify` on the same data (pure TS vs native C++); absolute MB/s to be measured | [P] |
| NFR-06 | Decode throughput ≥ 25% of native `JSON.parse`; ≥ 100% of a reference pure-JS CSV parser on flat tables | [P] |
| NFR-07 | Core package ≤ 25 KB min+gz, 0 runtime dependencies | [P] |
| NFR-08 | ESM + types; Node ≥ 20, modern browsers, Deno, Bun | hard |
| NFR-09 | Deterministic output under `deterministic: true` (byte-identical across runs and platforms) | hard |
