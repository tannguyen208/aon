// Near-exact cost estimate for the E003 pilot on Gemini, before any paid call.
// Data prefixes (dataset × format) are counted with the free Gemini countTokens API; the short system prompt
// and question are counted once per question with o200k (labelled approximate — a small share of the input).
// Usage (from bench/): node ai-eval/estimate-gemini.ts [--model gemini-3.8-flash] [--questions 120] [--trials 3]
import { getEncoding } from "js-tiktoken";
import { geminiCounter } from "../tokenizers/gemini.ts";
import { generate } from "../datasets/generators.ts";
import { generateQuestions, EVAL_DATASETS } from "./questions.ts";
import { encode as aonEncode } from "@aon-format/aon";
import YAML from "yaml";

const arg = (k: string, d: string) => {
  const i = process.argv.indexOf(`--${k}`);
  return i >= 0 ? process.argv[i + 1]! : d;
};
const model = arg("model", "gemini-3.8-flash");
const perDataset = Number(arg("questions", "120"));
const trials = Number(arg("trials", "3"));
const n = Number(arg("n", "100"));
const g = geminiCounter(model);
const o200k = getEncoding("o200k_base");
const SYSTEM_AND_PRIMER_TOKENS = 250; // system prompt (~70) + AON primer (134 o200k) + framing; conservative

const formats: Record<string, (d: unknown) => string | null> = {
  "json-compact": (d) => JSON.stringify(d),
  yaml: (d) => YAML.stringify(d),
  aon: (d) => aonEncode(d as never, { refs: false }),
  "aon-refs": (d) => aonEncode(d as never),
};
let calls = 0,
  inputTokens = 0,
  prefixTokens = 0;
const perFormat: Record<string, number> = {};
for (const ds of EVAL_DATASETS) {
  const data = generate(ds, n, 42).data;
  const qs = generateQuestions(ds, data as never, perDataset, 43);
  const qTokens = qs.reduce((a, q) => a + o200k.encode(q.text).length, 0);
  for (const [f, render] of Object.entries(formats)) {
    const text = render(data);
    if (text === null) continue;
    const prefix = await g.count(text);
    const fCalls = qs.length * trials;
    calls += fCalls;
    prefixTokens += prefix * fCalls;
    inputTokens += (prefix + SYSTEM_AND_PRIMER_TOKENS) * fCalls + qTokens * trials;
    perFormat[f] = (perFormat[f] ?? 0) + prefix;
  }
}
console.log(
  JSON.stringify(
    {
      model,
      datasets: EVAL_DATASETS.length,
      formatsCounted: Object.keys(formats),
      callsForTheseFormats: calls,
      inputTokens,
      prefixShare: +(prefixTokens / inputTokens).toFixed(3),
      prefixTokensPerFormatSummedOverDatasets: perFormat,
    },
    null,
    1,
  ),
);
