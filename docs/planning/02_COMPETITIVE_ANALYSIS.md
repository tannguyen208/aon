# 02 — Competitive Analysis

## 1. Comparison matrix
Scale: ●●● strong · ●● adequate · ● weak · — none · ? unknown. Ratings are [K]/[A] unless they cite E001 [M] or a source [V].

| Format | Tokens (uniform) | Tokens (irregular) | AI read accuracy | AI write accuracy | Lossless beyond JSON | Extended types | Reversible refs | Streaming | Bounded decode | Ecosystem | Implementation complexity |
|---|---|---|---|---|---|---|---|---|---|---|---|
| JSON compact | ● (+39% vs CSV [M]) | ●● | ●●● | ●●● | — | — | — | ●● (NDJSON) | depends on library | ●●● | low |
| JSON pretty | — (+96% vs CSV [M]) | ● | ●●● | ●●● | — | — | — | ● | depends on library | ●●● | low |
| CSV/TSV | ●●● [M] | — | ●● | ●● | — | — | — | ●●● | ● | ●●● | low |
| YAML | ● | ●● | ●● | ●● | ● (tags) | ● | ● (anchors) | ● | ● (alias bombs) | ●●● | very high |
| XML | — | ● | ●● | ●● | ● | ●● (XSD) | ● (IDREF) | ●● | ● (XXE) | ●●● | high |
| Markdown table | ●● | — | ●● | ●● | — | — | — | — | — | ●● | low |
| TRON | ●● (header can cost more than it saves [V]) | ? | ● (whole-format loss [V]) | ● [V] | — | — | — | ? | ? | ● | medium |
| ASON | ●● | ● (worse than JSON [V]) | ? | ? | ? (claimed) | — | ●● (value aliases, irreversibility untested) | ? | ? | ● | ? |
| MessagePack/CBOR | n/a (binary) | n/a | — | — | ●●● (CBOR tags) | ●●● | ● | ●●● | ●● | ●●● | medium |
| Protobuf/Avro | n/a | n/a | — | — | ●● | ●● | — | ●●● | ●●● | ●●● | medium |
| Parquet/Arrow | n/a | n/a | — | — | ●●● | ●●● | ● (dictionary) | ●● | ●● | ●●● | high |
| JSON+zstd/brotli | bytes only | bytes only | — | — | — | — | — | ●● | bomb risk | ●●● | low |
| **AON (proposed)** | ●●● (CSV parity raw; −3% to −66% with codecs [M]) | ●● (block lists; [Q]) | **[Q] to be measured** | not a goal (use JSON) | ●●● [P] | ●● [P] | ●●● reversible, scoped [P] | ●● [P] | ●●● [P] | — | medium |

## 2. Genuinely differentiated (keep)
1. **Reversible, scoped reference aliasing** with hash-pinned registries, in both a self-contained and a context profile. [A, limited search]
2. **Typed exactness in LLM-readable text**: uuid, datetime, decimal scale, bigint, IEEE specials, binary.
3. **An optimizer that knows about AI complexity**: it picks codecs within a budget for both tokens *and* comprehension risk, and falls back to raw tables or JSON-model forms.
4. **Security-first bounded decoding**, including expansion limits for codec-expanded columns.
5. **A published, reproducible benchmark methodology based on cost per correct answer.**

## 3. Ideas borrowed from existing technology (don't present as novel)
Tables with a header row (CSV, Markdown); dictionary, RLE, delta and sparse codecs (Parquet, ORC); binary profiles (CBOR, MessagePack); schema sharing (Avro, Protobuf); compression (zstd, Brotli); projection (GraphQL, SQL); value aliasing (ASON `$def`, YAML anchors).

## 4. Positioning
"AON is CSV-cheap structured text for model input that you can turn back into exactly the original data: typed, reference-aware, and safe to decode."
**Not:** a JSON replacement, a storage format, a binary transport, an LLM output format, or a prompt-injection defense.

## 5. Name and namespace check (2026-12-08)
| Item | Finding | Risk |
|---|---|---|
| npm `aon` | **taken** ("aon Solutions backend", v0.3.2) [V] | high |
| npm `@aon/core` | 404 for the package; whether the `@aon` scope is free is **unverified** | medium |
| npm `aon-format`, `adaptive-object-notation`, `aonjs` | 404 (no package published) [V] | low |
| GitHub | `Skyppex/aon` (Algebraic Object Notation), `Tomcat-42/aon`, `jesselpalmer/aon` ("Argona Object Notation … data format for agents", 2025-11), `Artificial-Object-Notation/aon-core` ("format optimized for modern AIs", 2025-11), `a-hansen/aon` [V] | **high confusion risk** |
| Trademark | "Aon" is the brand of Aon plc. Coverage of software is **unverified** | medium–high |
| `.aon` / `.aonc` | **unverified** | [Q] |

**Recommendation:** keep "AON" as a codename. Decide the name before G0 (ADR-010).
