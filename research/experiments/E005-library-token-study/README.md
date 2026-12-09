# E005 — Token study with the published library

`run.ts` repeats the E002 study with the real library (`@aon-format/aon`, workspace build) instead of the research sketch. It also covers 4 nested-document datasets added for ADR-014/015 evidence.

Run from the repo root: `npm run build && node research/experiments/E005-library-token-study/run.ts --n 100,1000 [--gemini gemini-3.8-flash]`. The Gemini option needs `GEMINI_API_KEY` in `bench/.env`; counting is free. This writes `results.json` (every row) and `summary.md` (generated tables). It needs `node bench/tokenizers/fetch-vendor.ts` once.

## What is compared (AGENTS.md B2/B3)
- **`aon-norefs`:** syntax and codecs only, against the best plain baseline min(compact JSON, CSV).
- **`aon`:** library defaults, references on. Compared against JSON/CSV given the *same* alias preprocessing, so reference savings are never credited to syntax.
- **`aon-context`:** ids in the registry, against JSON/CSV with ids replaced by aliases.
- **`aon-machine`:** high-compression target (delta, base58 UUIDs, implicit labels).

Every AON output is decoded again and compared exactly with the input.

## Results (2026-12-09, Node 24.22.1, 6 tokenizers: o200k, cl100k, Llama 3, Qwen2.5, Mistral-Nemo, DeepSeek-V3)
- **Round-trip:** 0 failures (28 datasets × 2 sizes × 4 AON variants).
- **Original 24 datasets, n=1000, geometric mean of `aon-norefs` / min(compact JSON, CSV):** 0.636–0.677, with 23/24 wins. This confirms the E002 sketch figures for the library.
- **Machine target:** 0.478–0.538.
- **Gemini (exact, `countTokens` API, `gemini-3.8-flash`, added 2026-12-09 with `--gemini gemini-3.8-flash`):** 0.639× the best plain baseline, 0.502× compact JSON, 23/24 wins, machine target 0.477×.
  - Gemini needs 1.29× the o200k tokens for the UUID-heavy users table (JSON) and 1.48× for random hex, so table and codec savings are larger on Gemini (timeseries −80.2%, boolean −49.5%).
  - Savings on nested documents are a little smaller (orders-nested −41.8%, org-chart −31.9%).
- **Fallback check:** no dataset exceeds compact JSON + 1% on any tokenizer.
- **References vs equally preprocessed baselines (o200k):** relational-fk −1.1%, knowledge-graph −5.2%, multi-turn-agent −10.8%.
- **Context profile vs equally preprocessed baselines (o200k):** −3.0%, −8.8%, −26.9%.
- **Nested documents, n=1000, o200k, vs compact JSON (CSV does not apply):**

| dataset | aon | aon-machine |
|---|---:|---:|
| orders-nested (addresses, line items, discounts) | −47.3% | −51.4% |
| org-chart (divisions → teams → members → certifications; projects → milestones) | −38.8% | −39.2% |
| k8s-manifests (containers inside nested spec objects) | −18.1% | −18.1% |
| geojson (mixed Point/LineString, coordinate arrays) | −15.7% | −15.7% |

## Limitations
- Synthetic data.
- No Claude or Gemini tokenizers (those need API access).
- No accuracy measurement (E003/E004).
