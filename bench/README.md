# @aon-format/bench (private)

Benchmark workspace. It is never a dependency of `packages/aon`.

| Path | What |
|---|---|
| `datasets/` | 24 seeded synthetic dataset generators (`node datasets/cli.ts --seed 42 --n 100,1000`) |
| `tokenizers/` | Offline token counters: o200k, cl100k, Llama 3, Qwen2.5, Mistral-Nemo, DeepSeek-V3. Run `node tokenizers/fetch-vendor.ts` once to download the pinned Hugging Face tokenizer files (gitignored). |
| `ai-eval/` | AI accuracy harness: code-computed ground truth, exact grading, McNemar test, paired bootstrap, cost per correct answer. Providers: `mock` (offline) and `anthropic`. |
| `PREREG.md` | Pre-registration for the E003 accuracy pilot. It is frozen before any paid run. |

## AI evaluation
```sh
node ai-eval/run.ts --provider mock --estimate             # offline dry run + size estimate
node ai-eval/run.ts --provider anthropic --estimate --exact # exact Claude token counts (needs credentials)
node ai-eval/run.ts --provider anthropic --model claude-opus-5-5 --price-in 4 --price-out 20   # paid run
```
For credentials, copy `.env.example` to `.env` or use an `ant auth login` profile. A paid run costs money: check `--estimate` first. Raw outputs go to `results/raw/` (gitignored).

## Integrity rules
Never edit numbers by hand. Report negative results. Give baselines the same preprocessing as AON. See `AGENTS.md` §9.
