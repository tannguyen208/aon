# E002 — Multi-tokenizer token study (AON-005) — DISPOSABLE

> Research artifact. `aon-sketch.ts` is a throwaway prototype of doc 05, not the production library.

## What it does
- **Datasets:** generates all 24 benchmark datasets (`bench/datasets`, seed 42) at n = 100 and 1000.
- **Formats:**
  - compact JSON, pretty JSON, YAML (`yaml@2.9.1`), and CSV (flat datasets only);
  - AON variants: `aon-raw` (no codecs, no types), `aon-nojson`, `aon` (const/seq codecs + types + `@json` fallback), `aon-refs` (text-profile references), `aon-context` (ids in an external registry);
  - equal-preprocessing baselines: `json+aliases`, `csv+aliases`, `json-context`, `csv-context`, built from the same alias plan as AON.
- **Round-trip check:** every AON output is decoded again and compared with the input as an exact JSON string, including key order. Context outputs are decoded with their registry.
- **Tokenizers:** counts with 6 offline tokenizers from 5 families: o200k_base and cl100k_base (OpenAI), Llama 3, Qwen2.5, Mistral-Nemo and DeepSeek-V3 (Hugging Face, pinned revisions; see `bench/tokenizers`).

Run from the repo root: `node bench/tokenizers/fetch-vendor.ts`, then `node research/experiments/E002-token-study/run.ts --n 100,1000`. Output goes to `results.json` (all rows) and `summary.md` (generated tables). `samples/` holds the first lines of each AON output.

**Not covered:** Claude and Gemini tokenizers. These are only available through provider APIs, which need credentials. OpenAI tokenizers are known to undercount Claude tokens, so **none of these numbers are Claude numbers**.

## Results (run 2026-12-08, Node 24.22.1; second iteration with ADR-012/013 codecs) — every number below comes from `summary.md`
- **Round-trip:** 0 failures across 24 datasets × 2 sizes × all AON variants, including adversarial data.
- **Geometric mean over 24 datasets at n = 1000, vs min(compact JSON, CSV):**

| tokenizer | o200k | cl100k | llama3 | qwen2.5 | mistral-nemo | deepseek-v3 |
|---|---:|---:|---:|---:|---:|---:|
| `aon` (default, AI-safe) / best | 0.673 | 0.677 | 0.676 | 0.636 | 0.636 | 0.672 |
| `aon` / compact JSON | 0.463 | 0.466 | 0.464 | 0.474 | 0.463 | 0.473 |
| `aon-max` / best | 0.532 | 0.538 | 0.537 | 0.477 | 0.479 | 0.532 |

- **Win counts:** `aon` beats the best baseline on **23/24** datasets; it ties only on `high-entropy-strings` (random hex, incompressible without re-encoding). `aon-max` wins **24/24**.
- **Fallback check:** no dataset exceeds compact JSON + 1% on any tokenizer.
- **How the iterations got here (o200k, `aon` vs best baseline):**
  1. Plain tables: about CSV parity.
  2. Constant/`seq`/typed columns: civil-structures −71%, sparse −40%, boolean −37%.
  3. `@json` fallback (ADR-012): nested and irregular data from +33–44% down to parity.
  4. Groups, JSON cells and keyed tables (ADR-013): nested-api **−59%**, irregular-objects **−43%**, large-dict **−46%**.
  5. `datetime=seq`, `cycle`, `fmt` and `prefix`: timeseries **−78%**, iot-sensors −71%, logs −31%, ecommerce −25%, users −15%.
- **`aon-max` extras** (delta, base58 UUIDs, implicit labels, hex64): relational-fk −61%, knowledge-graph −72%, cad-xyz −62%, users −29%. These are high-complexity and not for direct LLM input by default (ADR-007).
- **References:** `aon-refs` still equals `csv+aliases` within 0.1%, and `aon-context` equals the best context baseline within 0.4%. The reference savings come from preprocessing and the registry, not the syntax.
- **Caveat:** the medium codecs (`seq`, `datetime=seq`, `cycle`, `fmt`, `prefix`) make the model compute values. Their accuracy cost is unmeasured until E004.

## Limitations
- Synthetic data only.
- The sketch encoder uses a character-count heuristic for `@json`, which a real token-aware optimizer could improve.
- No accuracy measurement: that is E003 and E004.
- Only offline tokenizers were used.
