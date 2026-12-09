// E005 — token study with the published library (@aon-format/aon), replacing the E002 sketch numbers.
// Usage (repo root): npm run build && node research/experiments/E005-library-token-study/run.ts [--n 100,1000] [--seed 42]
// Requires `node bench/tokenizers/fetch-vendor.ts` once. Writes results.json + summary.md next to this file.
//
// Fair-comparison rules (AGENTS.md B2/B3):
//  - "aon-norefs" (syntax + codecs only) is compared with the best plain baseline min(json-compact, csv).
//  - "aon" (library defaults, references on) is compared with the best baseline given the SAME alias preprocessing
//    (json+aliases / csv+aliases) on datasets where references apply, so reference savings are never credited to syntax.
//  - "aon-context" is compared with json-context / csv-context (ids moved out of the payload for every format).
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import YAML from "yaml";
import { encode, decode, encodeContext, decodeContext, type AONValue } from "@aon-format/aon";
import { DATASET_NAMES, generate } from "../../../bench/datasets/generators.ts";
import { offlineTokenizers } from "../../../bench/tokenizers/index.ts";
import { geminiCounter } from "../../../bench/tokenizers/gemini.ts";
import { planRefs } from "../E002-token-study/aon-sketch.ts";

type J = null | boolean | number | string | J[] | { [k: string]: J };
type Obj = { [k: string]: J };
const here = dirname(fileURLToPath(import.meta.url));
const arg = (k: string, d: string) => {
  const i = process.argv.indexOf(`--${k}`);
  return i >= 0 ? process.argv[i + 1]! : d;
};
const sizes = arg("n", "100,1000").split(",").map(Number);
const seed = Number(arg("seed", "42"));
const isObj = (v: J): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

function csvCell(v: J | undefined): string {
  if (v === undefined || v === null) return "";
  const s = String(v);
  return /[",\n\r]|^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
/** CSV only for documents made of flat tables (+ top-level scalars as one-row tables); else null. */
function toCSV(data: J): string | null {
  if (!isObj(data)) return null;
  const blocks: string[] = [];
  for (const [k, v] of Object.entries(data)) {
    if (v === null || typeof v !== "object") {
      blocks.push(`${k}\n${csvCell(v)}`);
      continue;
    }
    if (!Array.isArray(v) || v.length === 0 || !v.every((r) => isObj(r) && Object.values(r).every((x) => x === null || typeof x !== "object")))
      return null;
    const cols: string[] = [];
    for (const r of v as Obj[]) for (const c of Object.keys(r)) if (!cols.includes(c)) cols.push(c);
    blocks.push([k, cols.join(","), ...(v as Obj[]).map((r) => cols.map((c) => csvCell(r[c])).join(","))].join("\n"));
  }
  return blocks.join("\n\n");
}

/** Format-independent alias preprocessing with the same plan the encoder uses. */
function aliasPreprocess(data: J, profile: "text" | "context"): J {
  const plan = planRefs(data, profile);
  if (!isObj(data) || plan.owners.size === 0) return data;
  const out: Obj = {};
  for (const [k, v] of Object.entries(data)) {
    const owner = plan.owners.get(k);
    const fks = plan.fk.get(k);
    if (!Array.isArray(v) || (!owner && !fks)) {
      out[k] = v;
      continue;
    }
    out[k] = (v as Obj[]).map((row, i) => {
      const r: Obj = {};
      if (owner && profile === "text") r.ref = `${owner.prefix}${i + 1}`;
      for (const [c, x] of Object.entries(row)) {
        const p = fks?.get(c);
        if (owner && profile === "context" && c === owner.idKey) r[c] = `${owner.prefix}${i + 1}`;
        else if (p && typeof x === "string") r[c] = `${p}${[...plan.owners.values()].find((y) => y.prefix === p)!.index.get(x)}`;
        else r[c] = x;
      }
      return r;
    });
  }
  return out;
}

const toks = offlineTokenizers();
console.error(`tokenizers: ${toks.map((t) => t.id).join(", ")}`);
interface Row { dataset: string; n: number; format: string; bytes: number; tokens: Record<string, number>; roundtrip?: boolean }
const rows: Row[] = [];
const failures: string[] = [];
const texts: string[] = []; // parallel to rows, for optional provider token counts

for (const name of DATASET_NAMES) {
  for (const n of sizes) {
    const data = generate(name, n, seed).data as J;
    const exact = JSON.stringify(data);
    const formats: Record<string, { text: string; roundtrip?: boolean }> = {};
    const add = (f: string, text: string | null, roundtrip?: boolean) => {
      if (text !== null) formats[f] = roundtrip === undefined ? { text } : { text, roundtrip };
    };
    const check = (f: string, text: string, back: () => unknown) => {
      let ok = false;
      try {
        ok = JSON.stringify(back()) === exact;
      } catch (e) {
        failures.push(`${name}/${n}/${f}: ${(e as Error).message}`);
      }
      if (!ok && !failures.some((x) => x.startsWith(`${name}/${n}/${f}`))) failures.push(`${name}/${n}/${f}: round-trip mismatch`);
      add(f, text, ok);
    };
    add("json-compact", exact);
    add("json-pretty", JSON.stringify(data, null, 2));
    add("yaml", YAML.stringify(data));
    add("csv", toCSV(data));
    const lib = (f: string, opts: Parameters<typeof encode>[1]) => {
      const text = encode(data as AONValue, opts);
      check(f, text, () => decode(text));
    };
    lib("aon-norefs", { refs: false });
    lib("aon", {});
    lib("aon-machine", { target: "machine" });
    const textAliased = aliasPreprocess(data, "text");
    if (textAliased !== data) {
      add("json+aliases", JSON.stringify(textAliased));
      add("csv+aliases", toCSV(textAliased));
    }
    const ctxAliased = aliasPreprocess(data, "context");
    if (ctxAliased !== data) {
      const { payload, registry } = encodeContext(data as AONValue, { scope: { tenant: "bench" } });
      check("aon-context", payload, () => decodeContext(payload, { registry, scope: { tenant: "bench" } }));
      add("json-context", JSON.stringify(ctxAliased));
      add("csv-context", toCSV(ctxAliased));
    }
    for (const [format, { text, roundtrip }] of Object.entries(formats)) {
      rows.push({ dataset: name, n, format, bytes: Buffer.byteLength(text), tokens: Object.fromEntries(toks.map((t) => [t.id, t.count(text)])), ...(roundtrip === undefined ? {} : { roundtrip }) });
      texts.push(text);
    }
    console.error(`${name} n=${n} done`);
  }
}

// Optional exact provider tokenizers (network): --gemini <model>[,<model>] uses the free countTokens API.
const providerIds: string[] = [];
const geminiModels = arg("gemini", "");
if (geminiModels) {
  for (const model of geminiModels.split(",")) {
    const g = geminiCounter(model);
    providerIds.push(g.id);
    let done = 0;
    await Promise.all(
      rows.map(async (r, i) => {
        r.tokens[g.id] = await g.count(texts[i]!);
        if (++done % 100 === 0) console.error(`${g.id}: ${done}/${rows.length}`);
      }),
    );
  }
}

writeFileSync(
  join(here, "results.json"),
  JSON.stringify({ seed, sizes, tokenizers: [...toks.map((t) => t.id), ...providerIds], library: "@aon-format/aon (workspace build)", node: process.version, failures, rows }, null, 1),
);

// ── summary (derived only from rows above) ──
const big = Math.max(...sizes);
const T = [...toks.map((t) => t.id), ...providerIds];
const get = (d: string, f: string, t: string) => rows.find((r) => r.dataset === d && r.n === big && r.format === f)?.tokens[t];
const pct = (a?: number, b?: number) => (a === undefined || b === undefined || !Number.isFinite(b) ? "—" : `${a < b ? "" : "+"}${(((a - b) / b) * 100).toFixed(1)}%`);
const minOf = (...xs: (number | undefined)[]) => {
  const v = xs.filter((x): x is number => x !== undefined);
  return v.length ? Math.min(...v) : undefined;
};
const lines: string[] = [];
lines.push(`# E005 results — published library (generated by run.ts; do not edit by hand)`, "", `seed ${seed}, sizes ${sizes.join("/")}, Node ${process.version}, tokenizers: ${T.join(", ")}`, "");
lines.push(`Round-trip failures: ${failures.length ? failures.join("; ") : "none"}`, "");
lines.push(`## A. Per dataset, n=${big}, o200k_base tokens`, "");
lines.push(
  "| dataset | json-compact | csv | yaml | aon-norefs | Δ norefs vs best plain | aon (default) | best aliased baseline | Δ aon vs aliased | aon-machine | Δ machine vs best plain |",
  "|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|",
);
for (const d of DATASET_NAMES) {
  const t = "o200k_base";
  const bestPlain = minOf(get(d, "json-compact", t), get(d, "csv", t));
  const bestAliased = minOf(get(d, "json+aliases", t), get(d, "csv+aliases", t));
  lines.push(
    `| ${d} | ${get(d, "json-compact", t)} | ${get(d, "csv", t) ?? "—"} | ${get(d, "yaml", t)} | ${get(d, "aon-norefs", t)} | ${pct(get(d, "aon-norefs", t), bestPlain)} | ${get(d, "aon", t)} | ${bestAliased ?? "—"} | ${bestAliased ? pct(get(d, "aon", t), bestAliased) : "—"} | ${get(d, "aon-machine", t)} | ${pct(get(d, "aon-machine", t), bestPlain)} |`,
  );
}
// Table B keeps the original 24 doc-15 datasets so it stays comparable with E002 and the website figures;
// the 4 nested-document datasets added later (ADR-014/015 evidence) appear per dataset in table A.
const CORE = DATASET_NAMES.filter((d) => !["orders-nested", "org-chart", "k8s-manifests", "geojson"].includes(d));
lines.push("", `## B. Geometric means over the ${CORE.length} original datasets, n=${big}`, "");
lines.push("| tokenizer | aon-norefs / best plain | aon-norefs / json-compact | wins (norefs < best plain) | aon-machine / best plain |", "|---|---:|---:|---:|---:|");
const g = (a: number[]) => Math.exp(a.reduce((s, x) => s + Math.log(x), 0) / a.length).toFixed(3);
for (const t of T) {
  const r1: number[] = [], r2: number[] = [], r3: number[] = [];
  let wins = 0;
  for (const d of CORE) {
    const best = minOf(get(d, "json-compact", t), get(d, "csv", t))!;
    r1.push(get(d, "aon-norefs", t)! / best);
    r2.push(get(d, "aon-norefs", t)! / get(d, "json-compact", t)!);
    r3.push(get(d, "aon-machine", t)! / best);
    if (get(d, "aon-norefs", t)! < best) wins++;
  }
  lines.push(`| ${t} | ${g(r1)} | ${g(r2)} | ${wins}/${CORE.length} | ${g(r3)} |`);
}
lines.push("", `## C. References (datasets where the alias plan applies), n=${big}, o200k_base`, "");
lines.push("| dataset | aon (refs) | best aliased (json/csv) | Δ | aon-context | best context baseline | Δ |", "|---|---:|---:|---:|---:|---:|---:|");
for (const d of DATASET_NAMES) {
  const t = "o200k_base";
  const ba = minOf(get(d, "json+aliases", t), get(d, "csv+aliases", t));
  if (ba === undefined) continue;
  const bc = minOf(get(d, "json-context", t), get(d, "csv-context", t));
  lines.push(`| ${d} | ${get(d, "aon", t)} | ${ba} | ${pct(get(d, "aon", t), ba)} | ${get(d, "aon-context", t) ?? "—"} | ${bc ?? "—"} | ${pct(get(d, "aon-context", t), bc)} |`);
}
lines.push("", `## D. Fallback check: aon-norefs > json-compact × 1.01 (any tokenizer, n=${big})`, "");
const h6: string[] = [];
for (const t of T) for (const d of DATASET_NAMES) if (get(d, "aon-norefs", t)! > get(d, "json-compact", t)! * 1.01) h6.push(`${d} (${t}: ${pct(get(d, "aon-norefs", t), get(d, "json-compact", t))})`);
lines.push(h6.length ? h6.join("; ") : "none");
writeFileSync(join(here, "summary.md"), lines.join("\n") + "\n");
console.error(`wrote results.json + summary.md; round-trip failures: ${failures.length}`);
