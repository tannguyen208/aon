// AI evaluation runner (AON-006). Usage (from bench/):
//   node ai-eval/run.ts --provider mock --estimate                       # offline dry run + size estimate
//   node ai-eval/run.ts --provider anthropic --model claude-opus-5-5 --estimate --exact   # exact Claude input tokens (needs credentials)
//   node ai-eval/run.ts --provider anthropic --model claude-opus-5-5 --price-in 4 --price-out 20   # real run (costs money)
// Options: --datasets a,b --formats f1,f2 --n 100 --questions 50 --trials 3 --seed 42 --concurrency 4 --effort medium --out results/raw/<name>
// AON output comes from the published library (workspace package @aon-format/aon; run `npm run build` at the repo root first).
// planRefs (alias plan for the equal-preprocessing baselines) still comes from the E002 sketch, which uses the same algorithm.
import { mkdirSync, writeFileSync, appendFileSync } from "node:fs";
import { join } from "node:path";
import YAML from "yaml";
import { getEncoding } from "js-tiktoken";
import { generate } from "../datasets/generators.ts";
import { encode as aonEncode } from "@aon-format/aon";
import { planRefs } from "../../research/experiments/E002-token-study/aon-sketch.ts";
import { generateQuestions, EVAL_DATASETS, type Question } from "./questions.ts";
import { grade, type Outcome } from "./grade.ts";
import { anthropicProvider, anthropicCountTokens, geminiProvider, geminiCountTokens, mockProvider, type Provider } from "./providers.ts";
import { wilson, mcnemarExact, pairedBootstrapCI, cpca } from "./stats.ts";

type J = null | boolean | number | string | J[] | { [k: string]: J };
type Obj = { [k: string]: J };
const arg = (k: string, d: string) => {
  const i = process.argv.indexOf(`--${k}`);
  return i >= 0 ? process.argv[i + 1]! : d;
};
const flag = (k: string) => process.argv.includes(`--${k}`);

const providerId = arg("provider", "mock");
const model = arg("model", "claude-opus-5-5");
const datasets = arg("datasets", EVAL_DATASETS.join(",")).split(",");
const formats = arg("formats", "json-compact,csv,yaml,aon,json+aliases,csv+aliases,aon-refs").split(",");
const n = Number(arg("n", "100"));
const perDataset = Number(arg("questions", "50"));
const trials = Number(arg("trials", "3"));
const seed = Number(arg("seed", "42"));
const concurrency = Number(arg("concurrency", "4"));
const effort = arg("effort", "medium") as "low" | "medium" | "high";
const priceIn = Number(arg("price-in", "0")),
  priceOut = Number(arg("price-out", "0"));
// Cache prices default to 10% (read) and 125% (write) of input; pass the provider's actual prices.
const priceCacheRead = Number(arg("price-cache-read", String(priceIn * 0.1))),
  priceCacheWrite = Number(arg("price-cache-write", String(priceIn * 1.25)));
const baseline = arg("baseline", "json-compact");
const outDir = arg("out", join("results", "raw", `${new Date().toISOString().slice(0, 10)}-${providerId}-${model}`));

// ── rendering (same alias plan as E002 for equivalent preprocessing) ──
const isObj = (v: J): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
function csvCell(v: J | undefined): string {
  if (v === undefined || v === null) return "";
  const s = String(v);
  return /[",\n\r]|^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
function toCSV(data: J): string | null {
  if (!isObj(data)) return null;
  const blocks: string[] = [];
  for (const [k, v] of Object.entries(data)) {
    if (v === null || typeof v !== "object") {
      blocks.push(`${k}\n${csvCell(v)}`);
      continue;
    }
    if (!Array.isArray(v) || !v.every((r) => isObj(r) && Object.values(r).every((x) => x === null || typeof x !== "object"))) return null;
    const cols: string[] = [];
    for (const r of v as Obj[]) for (const c of Object.keys(r)) if (!cols.includes(c)) cols.push(c);
    blocks.push([k, cols.join(","), ...(v as Obj[]).map((r) => cols.map((c) => csvCell(r[c])).join(","))].join("\n"));
  }
  return blocks.join("\n\n");
}
function aliasText(data: J): J {
  const plan = planRefs(data, "text");
  if (!isObj(data) || plan.owners.size === 0) return data;
  const out: Obj = {};
  for (const [k, v] of Object.entries(data)) {
    const owner = plan.owners.get(k),
      fks = plan.fk.get(k);
    if (!Array.isArray(v) || (!owner && !fks)) {
      out[k] = v;
      continue;
    }
    out[k] = (v as Obj[]).map((row, i) => {
      const r: Obj = {};
      if (owner) r.ref = `${owner.prefix}${i + 1}`;
      for (const [c, x] of Object.entries(row)) {
        const p = fks?.get(c);
        r[c] = p && typeof x === "string" ? `${p}${[...plan.owners.values()].find((y) => y.prefix === p)!.index.get(x)}` : x;
      }
      return r;
    });
  }
  return out;
}
const AON_PRIMER = [
  "Format notes (AON): `key: @table(N) a,b,c` is a table of N rows; each following line is one row, cells comma-separated in header order.",
  "`col=value` in a table header means every row has that value (it has no cell). `col=seq(a,d)`: row i (counting from 0) has value a+i*d.",
  "`@:C` first column: the row's alias (C1, C2, ...). `col:ref(C)`: the cell is an alias pointing to that row. `~`: field absent. `col:type` only declares the column type.",
].join("\n");

function render(format: string, data: J): { text: string; primer: string } | null {
  switch (format) {
    case "json-compact":
      return { text: JSON.stringify(data), primer: "" };
    case "json-pretty":
      return { text: JSON.stringify(data, null, 2), primer: "" };
    case "yaml":
      return { text: YAML.stringify(data), primer: "" };
    case "csv": {
      const t = toCSV(data);
      return t === null ? null : { text: t, primer: "Each block: table name, header row, data rows." };
    }
    case "json+aliases": {
      const a = aliasText(data);
      return a === data ? null : { text: JSON.stringify(a), primer: "Fields holding values like C12 refer to the row whose `ref` is C12." };
    }
    case "csv+aliases": {
      const a = aliasText(data);
      const t = a === data ? null : toCSV(a);
      return t === null
        ? null
        : { text: t, primer: "Each block: table name, header row, data rows. Values like C12 refer to the row whose `ref` is C12." };
    }
    case "aon":
      return { text: aonEncode(data, { refs: false }), primer: AON_PRIMER };
    case "aon-refs": {
      const a = aliasText(data);
      return a === data ? null : { text: aonEncode(data), primer: AON_PRIMER };
    }
    default:
      throw new Error(`unknown format ${format}`);
  }
}
const SYSTEM =
  'You answer questions about the data the user provides. Work carefully. End your reply with a JSON object of the form {"answer": <value>} containing only the final answer: a number for counts and sums (decimals exactly, no rounding), or the exact text/identifier as written in the data.';
// Data prefix is identical for every question on one dataset×format (cacheable); the question follows.
const dataPrefix = (fmt: string, text: string, primer: string) => `Data (${fmt}):\n\`\`\`\n${text}\n\`\`\`\n${primer ? primer + "\n" : ""}`;
const questionPart = (q: Question) => `Question: ${q.text}`;

// ── plan ──
interface Job {
  dataset: string;
  format: string;
  q: Question;
  trial: number;
  system: string;
  user: string;
  question: string;
}
const jobs: Job[] = [];
const skipped: string[] = [];
for (const ds of datasets) {
  const data = generate(ds, n, seed).data as J;
  const qs = generateQuestions(ds, data, perDataset, seed + 1);
  for (const f of formats) {
    const r = render(f, data);
    if (!r) {
      skipped.push(`${ds}/${f}`);
      continue;
    }
    for (const q of qs)
      for (let t = 0; t < trials; t++)
        jobs.push({
          dataset: ds,
          format: f,
          q,
          trial: t,
          system: SYSTEM,
          user: dataPrefix(f, r.text, r.primer),
          question: questionPart(q),
        });
  }
}
console.log(
  `jobs: ${jobs.length} calls (${datasets.length} datasets × ${formats.length} formats × ≤${perDataset} questions × ${trials} trials); skipped (format n/a): ${skipped.join(", ") || "none"}`,
);

if (flag("estimate")) {
  // Approximate with o200k (OpenAI tokenizer — undercounts Claude); --exact uses Claude count_tokens per unique prompt.
  const o200k = getEncoding("o200k_base");
  const unique = new Map<string, Job>();
  for (const j of jobs) unique.set(`${j.dataset}|${j.format}|${j.q.id}`, j);
  let approx = 0,
    exact = 0;
  for (const j of unique.values()) {
    approx += o200k.encode(j.system + j.user + j.question).length * trials;
    if (flag("exact") && providerId === "anthropic") exact += (await anthropicCountTokens(model, j.system, j.user, j.question)) * trials;
    if (flag("exact") && providerId === "gemini") exact += (await geminiCountTokens(model, j.system, j.user, j.question)) * trials;
  }
  const inTok = exact || approx;
  const outGuess = jobs.length * 400; // assumption: ~400 output tokens incl. adaptive thinking; replace after a pilot
  console.log(
    `input tokens: ${inTok.toLocaleString()} (${exact ? `exact, ${providerId} token counting API` : "APPROXIMATE, o200k — Claude and Gemini counts are typically higher"})`,
  );
  console.log(`output tokens (assumed 400/call): ${outGuess.toLocaleString()}`);
  if (priceIn || priceOut)
    console.log(
      `estimated cost: $${((inTok * priceIn + outGuess * priceOut) / 1e6).toFixed(2)} at $${priceIn}/$${priceOut} per MTok (before any prompt-caching discount)`,
    );
  if (providerId !== "mock") process.exit(0);
}

// ── run ──
const provider: Provider =
  providerId === "anthropic"
    ? anthropicProvider(model, effort)
    : providerId === "gemini"
      ? geminiProvider(model)
      : providerId === "mock"
        ? mockProvider(Number(arg("mock-accuracy", "0.9")))
        : (() => {
            throw new Error(`unknown provider ${providerId}`);
          })();
mkdirSync(outDir, { recursive: true });
const rawPath = join(outDir, "raw.jsonl");
writeFileSync(rawPath, "");
writeFileSync(
  join(outDir, "config.json"),
  JSON.stringify(
    {
      provider: provider.id,
      model: provider.model,
      effort,
      datasets,
      formats,
      n,
      perDataset,
      trials,
      seed,
      baseline,
      priceIn,
      priceOut,
      system: SYSTEM,
      primer: AON_PRIMER,
      node: process.version,
      startedAt: new Date().toISOString(),
    },
    null,
    2,
  ),
);

interface Rec {
  dataset: string;
  format: string;
  qid: string;
  type: string;
  trial: number;
  outcome: Outcome;
  inTok: number;
  cacheRead: number;
  cacheWrite: number;
  outTok: number;
  latencyMs: number;
  model: string;
  text: string;
}
const recs: Rec[] = [];
let next = 0;
async function worker() {
  while (next < jobs.length) {
    const j = jobs[next++]!;
    let rec: Rec;
    try {
      const res = await provider.complete({ system: j.system, user: j.user, question: j.question, maxTokens: 16000 }, j.q);
      const outcome: Outcome = res.stop === "refusal" ? "refusal" : grade(j.q, res.text);
      rec = {
        dataset: j.dataset,
        format: j.format,
        qid: j.q.id,
        type: j.q.type,
        trial: j.trial,
        outcome,
        inTok: res.inputTokens,
        cacheRead: res.cacheReadTokens,
        cacheWrite: res.cacheWriteTokens,
        outTok: res.outputTokens,
        latencyMs: Math.round(res.latencyMs),
        model: res.model,
        text: res.text.slice(-400),
      };
    } catch (e) {
      rec = {
        dataset: j.dataset,
        format: j.format,
        qid: j.q.id,
        type: j.q.type,
        trial: j.trial,
        outcome: "error",
        inTok: 0,
        cacheRead: 0,
        cacheWrite: 0,
        outTok: 0,
        latencyMs: 0,
        model: provider.model,
        text: String((e as Error).message).slice(0, 300),
      };
    }
    recs.push(rec);
    appendFileSync(rawPath, JSON.stringify(rec) + "\n");
    if (recs.length % 50 === 0) console.log(`${recs.length}/${jobs.length}`);
  }
}
await Promise.all(Array.from({ length: concurrency }, worker));

// ── summary ──
const ok = (r: Rec) => (r.outcome === "correct" ? 1 : 0);
const lines = [
  `# AI eval summary (${provider.id} / ${provider.model}, effort ${effort})`,
  "",
  `n=${n}, ${perDataset} questions/dataset, ${trials} trials, seed ${seed}. Errors and refusals count as incorrect and are listed.`,
  "",
];
lines.push(
  `| format | calls | accuracy | 95% CI (Wilson) | input tok/call | output tok/call | CPCA $ (uncached / billed) | Δacc vs ${baseline} (95% CI, paired bootstrap) | McNemar p | errors/refusals/unparseable |`,
  "|---|---:|---:|---|---:|---:|---:|---|---:|---|",
);
const key = (r: Rec) => `${r.dataset}|${r.qid}|${r.trial}`;
const baseMap = new Map(recs.filter((r) => r.format === baseline).map((r) => [key(r), r]));
for (const f of formats) {
  const rs = recs.filter((r) => r.format === f);
  if (!rs.length) continue;
  const correct = rs.reduce((a, r) => a + ok(r), 0);
  const [lo, hi] = wilson(correct, rs.length);
  // inT = all input tokens as if uncached (fair format comparison); billed = actual cost with cache pricing
  const inT = rs.reduce((a, r) => a + r.inTok + r.cacheRead + r.cacheWrite, 0),
    outT = rs.reduce((a, r) => a + r.outTok, 0);
  const billed =
    rs.reduce((a, r) => a + r.inTok * priceIn + r.cacheRead * priceCacheRead + r.cacheWrite * priceCacheWrite + r.outTok * priceOut, 0) /
    1e6;
  const paired = rs.filter((r) => baseMap.has(key(r)));
  let delta = "—",
    p = "—";
  if (f !== baseline && paired.length) {
    const a = paired.map(ok),
      b = paired.map((r) => ok(baseMap.get(key(r))!));
    const [dl, dh] = pairedBootstrapCI(a, b);
    const mean = (a.reduce((x, y) => x + y, 0) - b.reduce((x, y) => x + y, 0)) / a.length;
    delta = `${(mean * 100).toFixed(1)} pp (${(dl * 100).toFixed(1)}, ${(dh * 100).toFixed(1)})`;
    const bb = a.filter((x, i) => x === 1 && b[i] === 0).length,
      cc = a.filter((x, i) => x === 0 && b[i] === 1).length;
    p = mcnemarExact(bb, cc).toPrecision(3);
  }
  const bad = ["error", "refusal", "unparseable"].map((o) => rs.filter((r) => r.outcome === o).length).join("/");
  lines.push(
    `| ${f} | ${rs.length} | ${((correct / rs.length) * 100).toFixed(1)}% | ${(lo * 100).toFixed(1)}–${(hi * 100).toFixed(1)}% | ${Math.round(inT / rs.length)} | ${Math.round(outT / rs.length)} | ${priceIn || priceOut ? `${cpca(inT, outT, correct, { inputPerMTok: priceIn, outputPerMTok: priceOut }).toFixed(5)} / ${(correct ? billed / correct : Infinity).toFixed(5)}` : "—"} | ${delta} | ${p} | ${bad} |`,
  );
}
writeFileSync(join(outDir, "summary.md"), lines.join("\n") + "\n");
console.log(lines.join("\n"));
