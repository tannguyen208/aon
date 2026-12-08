# 08 — Codec Design

Every codec has these properties: **exact applicability check** (never inferred from samples alone; sampling may only *shortlist*), **declared-size expansion guard**, **lazy `ColumnSource`**, an **LLM complexity class**, and a **cost estimate**.

## 1. Codec table
n = rows, k = distinct values, r = runs, s = non-default entries.

| Codec | Text form | Applies when (exact) | Encode time | Decode time | Decode memory (lazy) | Random access to parsed column | AI complexity | Phase |
|---|---|---|---|---|---|---|---|---|
| raw | cells | always | O(n) | O(n) | O(n) | O(1) | low | 1 |
| row (tabular) | `@table(N)` rows (unindented, `,`-delimited) | all elements are objects with the same key *set* and order (exact mode) or set (semantic mode); cell values primitive | O(n·f) | O(n·f) | O(n·f) | O(1) | low | 1 |
| const | `f=v` | all n values exactly equal (≡, incl. type) | O(n) | O(1) setup | O(1) | O(1) | low | 1 |
| seq | `f=seq(a,d)` | n ≥ 3, all values int (or decimal of one scale), v_i = a + i·d exactly, no overflow | O(n) | O(1) | O(1) | O(1) | medium | 1 |
| ref | `f:ref(P)` cells `P17` | values are identifiers present in alias namespace P | O(n) avg (hash) | O(n) | O(n) | O(1) | low (with labels) | 2 |
| dict | `f:dict(…)` cells = index | k ≤ `maxDictEntries` (default 64) and estimated tokens saved > dict overhead | O(n) | O(n) | O(n+k) | O(1) | medium | 3 |
| rle | `f=rle(v*c,…)` | r ≤ n/`minAvgRun` (default 8) | O(n) | O(r) setup | O(r) | O(log r) (binary search on prefix sums) | high (counting) | 3 |
| sparse | `f=sparse(d;i:v,…)` | s/n ≤ `maxSparseRatio` (default 0.1) | O(n) | O(s) | O(s) | O(log s) | medium | 3 |
| delta | `f=delta(a;…;q)` | numeric with fixed scale q, deltas exactly representable, all values reconstructable as exact decimals | O(n) | O(n) | O(n) or O(n/c) with checkpoints | O(c) with checkpoint stride c | **high** | 3 |
| uuid repr | canonical / base58 / … | typed uuid column | O(n) | O(n) | O(n) | O(1) | see §3 | 2 (canonical only), others gated |

The absent marker `~` and type annotations are part of the core grammar. They are not codecs.

## 2. Rules shared by all codecs
1. **Verification, not inference.** For example, `seq` checks every value. A column of UUIDs, timestamps or ids is never treated as a sequence unless the check passes. Random v4 UUIDs naturally fail every codec except raw and ref [T].
2. **Exact arithmetic.** seq and delta on decimals use scaled `bigint` (value × 10^scale). Floats are only eligible for seq/delta if every value is exactly `k × q` for decimal q **and** the shortest repr round-trips. Otherwise the column stays raw.
3. **Overflow.** Results outside the safe integer range for `int` give `AON_E_CODEC_INVALID` (encoder: codec not applicable).
4. **Expansion accounting.** Before allocation, each codec reports `declaredValues` (n) and `declaredBytesUpperBound`. The guard sums these across the document.
5. **Fallback.** If no codec beats raw by more than `minGain` (default 2% of column tokens, plus a header overhead estimate), raw is used.

## 3. UUID representation
E001 [M], o200k tokens per id: canonical v4 23.75 · hex32 19.45 · base64url 16.11 · base58 16.11 · base85 15.73 · alias 3.00. For v7, base85 (20 chars) costs **more** than base58 (21 chars).

Decisions:
- **AI-facing profiles (`ai-safe`, default):** canonical UUID or alias. Re-encoded UUIDs (base58/base85) are machine-only, because an LLM cannot verify or emit them in canonical form without a tool, and copying them back into tool calls risks corrupting them [A, to be measured in AON-037].
- **Machine/storage profile:** CBOR/binary (16 bytes) is the right answer. Text base-N encodings are off by default, `uuidRepr: 'base58'` is opt-in, and every choice is gated on measured tokens for the target tokenizer.
- **Aliases** are the dominant lever. Self-contained: legend or owning-table cost ≈ (uuid tokens + label tokens) per *distinct* id, plus 3 tokens per reference. Break-even: aliasing pays off when an id is referenced ≥ 1 time beyond its definition, or always in context mode.

## 4. Row vs columnar
AON v0.1 has **no standalone columnar layout**. Whole-column codecs live in the header field spec; everything else is row cells. Reasons: row layout matches the CSV and Markdown tables that models know well. A record split across many columns needs cross-referencing by index, which is a known weakness for LLMs [A]. And columnar mostly helps byte compressors, which do not apply to tokens. Reconsider (ADR-003) if AI evaluation shows columnar wins for aggregation tasks.

## 5. Hybrid example (illustrative output of the optimizer)
Input: 1000 users (v4 id, name, dept from 5 values, active always true, joined datetime, rank 1..1000).
```
@aon 0.1 codecs=seq
users[1000]{id:uuid,name,dept,active=true,joined:datetime,rank=seq(1,1)}:
  2f0c…,user1,Engineering,2026-01-03T10:00:00Z
  …
```
The dictionary is *not* chosen for `dept`: the names are 1–3 tokens and indices are 1 token, so the gain is below `minGain` (E001: dict +1.1%).
