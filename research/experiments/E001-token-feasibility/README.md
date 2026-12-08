# E001 — Token Feasibility Experiment (DISPOSABLE)

> Research artifact only. Not production code. Nothing under `packages/` may import from here.

## Purpose
Test four planning assumptions against real tokenizer output, before any syntax is fixed:
1. Does a shorter UUID text mean fewer tokens?
2. How much of a typical record payload is UUID text?
3. How much do AON codecs (constant, dictionary, sequence, delta, aliases) save compared with JSON and CSV?
4. How much of that saving remains when the baselines get the same preprocessing?
It also measures which grammar choices (row indentation, delimiter) cost tokens (`delim.mjs`).

## Setup (run 2026-12-08)
- Node v24.22.1, `js-tiktoken@1.0.21` with the `o200k_base` and `cl100k_base` encodings.
- **These are OpenAI tokenizers.** They undercount Claude tokens, so none of these numbers apply to Claude, Gemini or open-weight models. E002 extends the study to other tokenizer families.
- Seeded PRNG (mulberry32, seed `0xA0A0`), synthetic data, one run. Token counts are deterministic.
- The AON strings are built by hand in the draft syntax from doc 05. There is no AON encoder yet.

Run: `npm install && npm start` (writes `results.json`), and `node delim.mjs` (writes `delim-results.txt`).

## Results (o200k_base; cl100k within ±2%)

### UUID representations (tokens per id)
| Repr | v4 | v7 |
|---|---:|---:|
| canonical (36 chars) | 23.75 | 21.58 |
| hex32 (32) | 19.45 | 18.00 |
| base64url (22) | 16.11 | 14.91 |
| base58 (21–22) | 16.11 | **14.60** |
| base85 (20) | 15.73 | **16.07** |
| alias `U123` | 3.00 | 3.00 |

### Grammar choices (1,000 rows, `delim.mjs`)
| Variant | with uuid column | without |
|---|---:|---:|
| rows indented 2 spaces, `\|` | 32,321 | 8,388 |
| rows indented 2 spaces, `,` | 31,321 | 8,388 |
| rows unindented, `\|` | 30,706 | 7,388 |
| **rows unindented, `,`** | **29,706** | **7,388** |
| rows unindented, tab | 29,706 | 7,388 |
| rows unindented, `, ` or ` \| ` | 31,706 | 8,388 |

### Payloads
| Case | Representation | Tokens | vs CSV | vs JSON compact |
|---|---|---:|---:|---:|
| users ×1000 (v4 id, name, enum dept, constant bool, int) | JSON pretty | 61,143 | +96% | +42% |
| | JSON compact | 43,143 | +39% | 0 |
| | CSV | 31,149 | 0 | −28% |
| | AON table, raw | 31,157 | +0.0% | −28% |
| | AON table + constant column | 30,160 | −3.2% | −30% |
| | AON + constant + dictionary | 29,798 | −4.3% | −31% |
| | JSON compact, ids removed (preprocessing) | 17,379 | — | −60% |
| | AON context, ids in registry | 9,397 | — | −78% |
| relational: 200 customers, 1000 orders, FK UUIDs | JSON compact | 68,775 | +18% | 0 |
| | CSV (2 tables) | 58,443 | 0 | −15% |
| | AON raw | 58,458 | +0.0% | −15% |
| | JSON + FK aliases (self-contained) | 48,917 | — | −29% |
| | CSV + FK aliases (self-contained) | 37,351 | −36% | −46% |
| | AON refs (self-contained, typed) | 37,378 | −36% | −46% |
| | AON context, all ids in registry | 11,907 | — | −83% |
| stations ×101 (sequence + constant columns) | JSON compact | 1,369 | +107% | 0 |
| | CSV | 661 | 0 | −52% |
| | AON raw | 668 | +1% | −51% |
| | AON `seq` + constant | 222 | **−66%** | −84% |
| coords ×500 (fixed-point 3dp random walk) | raw list | 2,500 | — | — |
| | delta | 1,011 | −60% vs raw | — |

## Findings
- **F1 (confirmed): character length does not predict token count.** For v7, base85 is shorter than base58 but costs 1.5 more tokens per id.
- **F2: random UUIDs dominate the token cost.** About 71% of the users table is UUID text. Re-encoding a UUID saves at most ~33%. Only aliasing or omitting ids saves more.
- **F3: grammar details cost real tokens.** Indenting rows costs 1 token per row. A `|` after hex costs 1 more token per row than `,`. The AON grammar therefore uses count-delimited, unindented rows with a `,` delimiter. That is how an AON raw table reaches CSV parity (+8 tokens of header).
- **F4: syntax-only codecs save little on id-heavy data.** Constant and dictionary codecs saved 3–4% against CSV.
- **F5: reference aliasing saves 36% against CSV, but CSV gets the same saving** when given the same preprocessing (CSV+aliases 37,351 vs AON 37,378). AON's value here is that the transformation is **reversible and typed**, not that it uses fewer tokens.
- **F6: `seq` and constant codecs give large savings on regular data** (−66% vs CSV on stations). Delta saves 60% but needs arithmetic to read, which is high complexity for an LLM (doc 13).
- **F7: comprehension accuracy was not measured.** That is E003 and E004.

## Limitations
Synthetic data, one tokenizer family, hand-written AON strings, no accuracy measurement. Use these numbers to decide what to test next, never as public claims.
