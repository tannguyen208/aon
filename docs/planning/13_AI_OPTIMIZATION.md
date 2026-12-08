# 13 — AI and LLM Optimization

## 1. Objective
Minimize **cost per correct answer (CPCA)** = (input tokens·p_in + output tokens·p_out + tool-call overhead + retries) / correct answers. Tokens are a means, not the goal.

## 2. Evidence so far
- Compact notations can cost accuracy (arXiv:2605.29676) [V]:
  - In tool-calling benchmarks, token-optimized formats saved up to 27% of tokens at an accuracy cost of up to 14 pp vs JSON.
  - Failures cascaded in multi-turn settings.
  - Compressing the model's *output* hurt most.
  - Header and declaration overhead can exceed the savings when little repeats.
- AON's own measurement, the E001 delimiter study (`research/experiments/E001-token-feasibility/delim-results.txt`) [M]:
  - Indenting table rows costs 1 token per row.
  - After hex cells, `|` costs 1 more token per row than `,`. Tab costs the same as `,`.
  - Hence AON uses unindented, `,`-delimited rows.
- **Implication:** AON's extra syntax (directives, codecs, aliases) adds the same kind of risk. It must be bought only where measured CPCA improves.

## 3. Codec complexity classes and AI-safe profile
| Class | Constructs | In `target:'llm'` (aiSafe) default? |
|---|---|---|
| Low | raw cells, `@table` rows, const (`f=v`), typed columns, absent `~`, ref with **explicit labels** | yes |
| Medium | seq, dict, sparse, implicit alias labels, legend blocks | seq yes (common in engineering data: stations, indices); dict/sparse only if CPCA eval passes (AON-041) |
| High | delta, rle with many runs, nested refs, base-N UUIDs, binary | **no**, unless `tools.decode` is exposed to the agent |

Rule: the model should never have to do arithmetic over more than one step or count rows to find a value. That is why alias labels are explicit by default: `C17` appears on its own row, so the model doesn't have to count to row 17.

## 4. Prompt layout guidance (emitted by `encode` when `target:'llm'`)
1. Stable parts first (schema, dict, legend), then volatile rows. This maximizes provider prefix-cache hits [K].
2. An optional one-line **format primer** (≤ 40 tokens), included only when the document uses medium codecs. For example: `# f=v: every row has v; seq(a,d): row i = a+i·d; ~: field absent; P12: alias, see P table.` Its cost always counts in benchmarks.
3. Recommend JSON (+ JSON Schema / structured outputs) for model *output*. Do not ask models to write AON.

## 5. Tool-based access (AON Query, design only for now)
Tools: `getRecord(table, alias|index)`, `getField(table, alias, field)`, `getRange(table, from, to, fields?)`, `filterRecords(table, predicate-DSL, fields?, limit)`, `aggregate(table, op, field, groupBy?)`, `resolveReference(alias)`, `decodeBlock(blockId)`.
- Predicate DSL is a JSON AST (`{"op":"eq","field":"status","value":"done"}`). **No expression strings, no eval** (doc 14 T10).
- All tools are scoped to a registry snapshot and tenant. Results are size-limited and paginated.
- Benchmarks must charge tool schema tokens (sent every turn unless cached), call and response tokens, and extra round-trip latency.
- Expected outcome [A]: tools beat inline data for large tables (≫ context) and for exact aggregation. Inline AON wins for small and medium tables answered in one shot. The crossover point is a benchmark output (AON-044).

## 6. Tokenizers
A pluggable `Tokenizer` interface. Planned adapters: OpenAI o200k/cl100k (js-tiktoken, measured in E001); Llama 3 / Qwen / Mistral via Hugging Face `tokenizers` JSON (open-weight); Anthropic and Google via their **token-counting APIs** (network calls, so benchmark harness only, never in the library runtime) [Q: availability, rate limits and terms to be checked in AON-003]. Results are reported per tokenizer. No universal ratio.

## 7. Multi-turn consistency
Session registries are append-only (doc 10 §5), so `C17` means the same entity across turns. Evaluation includes multi-turn tasks where turn 3 refers to an alias from turn 1, and checks resolution accuracy and cross-session leakage (aliases from another session must be rejected by the tool layer).
