# Pre-registration — E003 pilot AI evaluation (AON-004)

Status: **DRAFT. Freeze before the first paid call.** Changes after freezing must be logged in §9 with a reason.
Harness: `bench/ai-eval/` (commit to be recorded at freeze). The AON emitter is the published library `@aon-format/aon` (workspace build); record its version at freeze.

## 1. Question
Is AON non-inferior in answer accuracy to the best plain baseline, and does it have a lower cost per correct answer (CPCA)?

## 2. Hypotheses (two-sided tests, α = 0.05, Holm-corrected across datasets)
- **H1 (non-inferiority):** accuracy(aon) − accuracy(json-compact) > −2 pp. Declared when the lower bound of the 95% paired-bootstrap CI is above −2 pp.
- **H2 (non-inferiority vs CSV on flat datasets):** the same test as H1, against `csv`.
- **H3 (references):** accuracy(aon-refs) − accuracy(csv+aliases) > −2 pp, and the same against json+aliases.
- **H4 (CPCA):** the CPCA ratio aon / json-compact is < 1, with a 95% bootstrap CI that excludes 1, on at least one dataset.
- **Exploratory, no confirmatory claims:** results by question type (lookup / count / sum / argmax / join); YAML.

## 3. Materials
- **Datasets** (seed 42, n = 100): users-uuidv4, relational-fk, civil-structures, financial-decimals, logs, enum-heavy, multi-turn-agent.
- **Questions:** `generateQuestions(dataset, data, 120, seed 43)`. Ground truth is computed by code (`bench/ai-eval/questions.ts`). Unique texts only.
- **Formats:** json-compact, csv, yaml, aon, json+aliases, csv+aliases, aon-refs. Alias formats exist only where the alias plan applies (relational-fk, multi-turn-agent).
- **Prompts:** fixed system prompt plus a data block plus a per-format primer. Measured AON primer: **134 o200k tokens**, above doc 13's ≤ 40-token target; E004 tests shorter primers. Primer tokens are charged to the format. Exact text is in `run.ts` and is written to `config.json` on every run.
- **Answers:** the last `{"answer": …}` object in the reply. Exact grading (`grade.ts`): numbers compared as exact decimals, strings compared after trimming. No LLM judge.

## 4. Models — **decision needed from the project owner**
At least 3 models, chosen before freezing. Proposal:
- Claude Opus 5.5 (`claude-opus-5-5`), effort `medium`, adaptive thinking (thinking cannot be turned off on this model).
- One small or cheap model.
- One open-weight model (via an OpenAI-compatible endpoint; adapter still to be written).

**No automatic model fallback.** Refusals are recorded as their own outcome and count as incorrect.

## 5. Sample size and power
- 120 questions × 7 datasets × 3 trials = up to 2,520 paired items per format per model. Fewer for alias formats (2 datasets → 720 items, which is under-powered for H3 at 2 pp; H3 is therefore *indicative* in the pilot).
- A 2 pp margin at ~80% accuracy needs roughly 2.5k paired items for 80% power (normal approximation).

## 6. Cost estimate (from `run.ts --estimate`)
- About 11,800 calls per model. About 59M input tokens by **o200k count, which undercounts Claude**; get exact counts with `--estimate --exact` once credentials exist.
- About 4.7M output tokens, assuming ~400 per call including thinking. This is an assumption; a 50-call smoke run will calibrate it.
- At Opus 5.5 list price ($4 / $20 per MTok), **about $330 per model before caching**. The data block is a cacheable prefix shared by up to 360 calls, so cache reads ($0.20/MTok for Opus 5.5 per the cached price table; re-check before the run) should cut input cost substantially. Both uncached-equivalent and billed CPCA are reported.

## 7. Analysis (exactly as implemented in `run.ts` summary + `stats.ts`)
- Accuracy with Wilson 95% CI.
- Paired difference vs baseline, matched on (dataset, question, trial), with a 10k-resample bootstrap CI (seed 1). Exact McNemar test on discordant pairs. Holm correction across the 7 datasets for H1/H2.
- CPCA computed with all input tokens priced uncached, plus the billed CPCA.
- Errors, refusals and unparseable replies count as incorrect and are reported separately.

## 8. Stopping rules
- Run a smoke test first (`--questions 5 --trials 1`). Stop and fix if the error rate exceeds 2% or the unparseable rate exceeds 5% for every format alike. These are harness problems, not format effects.
- No peeking at results by format before all calls finish. No optional stopping.

## 9. Deviations log
| date | change | reason |
|---|---|---|
| — | — | — |
