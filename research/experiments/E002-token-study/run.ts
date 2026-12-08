// E002 — multi-tokenizer token study (AON-005). DISPOSABLE research runner.
// Usage (from repo root): node research/experiments/E002-token-study/run.ts [--n 100,1000] [--seed 42]
// Requires: bench deps installed and `node bench/tokenizers/fetch-vendor.ts` run once.
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import YAML from "../../../bench/node_modules/yaml/dist/index.js";
import { DATASET_NAMES, generate } from "../../../bench/datasets/generators.ts";
import { offlineTokenizers } from "../../../bench/tokenizers/index.ts";
import { decode, encode, planRefs, type Registry } from "./aon-sketch.ts";

type J = null | boolean | number | string | J[] | { [k: string]: J };
type Obj = { [k: string]: J };
const here = dirname(fileURLToPath(import.meta.url));
const arg = (k: string, d: string) => { const i = process.argv.indexOf(`--${k}`); return i >= 0 ? process.argv[i + 1]! : d; };
const sizes = arg("n", "100,1000").split(",").map(Number);
const seed = Number(arg("seed", "42"));
const isObj = (v: J): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

// ── baselines ──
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
    if (v === null || typeof v !== "object") { blocks.push(`${k}\n${csvCell(v)}`); continue; }
    if (!Array.isArray(v) || v.length === 0 || !v.every((r) => isObj(r) && Object.values(r).every((x) => x === null || typeof x !== "object"))) return null;
    const cols: string[] = [];
    for (const r of v as Obj[]) for (const c of Object.keys(r)) if (!cols.includes(c)) cols.push(c);
    blocks.push([k, cols.join(","), ...(v as Obj[]).map((r) => cols.map((c) => csvCell(r[c])).join(","))].join("\n"));
  }
  return blocks.join("\n\n");
}

/** Format-independent preprocessing equivalent to AON references (same plan, plain alias strings). */
function aliasPreprocess(data: J, profile: "text" | "context"): J {
  const plan = planRefs(data, profile);
  if (!isObj(data) || plan.owners.size === 0) return data;
  const out: Obj = {};
  for (const [k, v] of Object.entries(data)) {
    const owner = plan.owners.get(k);
    const fks = plan.fk.get(k);
    if (!Array.isArray(v) || (!owner && !fks)) { out[k] = v; continue; }
    out[k] = (v as Obj[]).map((row, i) => {
      const r: Obj = {};
      if (owner && profile === "text") r.ref = `${owner.prefix}${i + 1}`;
      for (const [c, x] of Object.entries(row)) {
        const p = fks?.get(c);
        if (owner && profile === "context" && c === owner.idKey) r[c] = `${owner.prefix}${i + 1}`;
        else if (p && typeof x === "string") {
          const o = [...plan.owners.values()].find((y) => y.prefix === p)!;
          r[c] = `${p}${o.index.get(x)}`;
        } else r[c] = x;
      }
      return r;
    });
  }
  return out;
}

const toks = offlineTokenizers();
console.error(`tokenizers: ${toks.map((t) => t.id).join(", ")}`);
interface Row { dataset: string; n: number; format: string; bytes: number; tokens: Record<string, number>; roundtrip?: boolean; note?: string }
const rows: Row[] = [];
const failures: string[] = [];

for (const name of DATASET_NAMES) {
  for (const n of sizes) {
    const data = generate(name, n, seed).data as J;
    const exact = JSON.stringify(data);
    const formats: Record<string, { text: string; roundtrip?: boolean; note?: string }> = {};
    const add = (f: string, text: string | null, extra: { roundtrip?: boolean; note?: string } = {}) => { if (text !== null) formats[f] = { text, ...extra }; };
    const aon = (f: string, opt: Parameters<typeof encode>[1]) => {
      const { text, registry } = encode(data, opt);
      let ok = false;
      try { ok = JSON.stringify(decode(text, registry as Registry)) === exact; } catch (e) { failures.push(`${name}/${n}/${f}: ${(e as Error).message}`); }
      if (!ok && !failures.some((x) => x.startsWith(`${name}/${n}/${f}`))) failures.push(`${name}/${n}/${f}: round-trip mismatch`);
      add(f, text, { roundtrip: ok, note: opt.profile === "context" ? `registry ${Object.values(registry).reduce((a, b) => a + b.length, 0)} ids (external)` : undefined });
    };
    add("json-compact", exact);
    add("json-pretty", JSON.stringify(data, null, 2));
    add("yaml", YAML.stringify(data));
    add("csv", toCSV(data));
    aon("aon-raw", { profile: "text", codecs: false, refs: false, types: false });
    aon("aon-nojson", { profile: "text", codecs: true, refs: false, types: true });
    aon("aon", { profile: "text", codecs: true, refs: false, types: true, jsonFallback: true });
    aon("aon-max", { profile: "text", codecs: true, refs: true, types: true, jsonFallback: true, max: true });
    const textAliased = aliasPreprocess(data, "text");
    if (textAliased !== data) {
      aon("aon-refs", { profile: "text", codecs: true, refs: true, types: true, jsonFallback: true });
      add("json+aliases", JSON.stringify(textAliased));
      add("csv+aliases", toCSV(textAliased));
    }
    const ctxAliased = aliasPreprocess(data, "context");
    if (ctxAliased !== data) {
      aon("aon-context", { profile: "context", codecs: true, refs: true, types: true, jsonFallback: true });
      add("json-context", JSON.stringify(ctxAliased), { note: "ids → aliases, registry external" });
      add("csv-context", toCSV(ctxAliased), { note: "ids → aliases, registry external" });
    }
    for (const [format, { text, roundtrip, note }] of Object.entries(formats)) {
      rows.push({ dataset: name, n, format, bytes: Buffer.byteLength(text), tokens: Object.fromEntries(toks.map((t) => [t.id, t.count(text)])), roundtrip, note });
    }
    if (n === Math.max(...sizes)) writeFileSync(join(here, "samples", `${name}.aon`), encode(data, { profile: "text", codecs: true, refs: true, types: true, jsonFallback: true }).text.split("\n").slice(0, 12).join("\n") + "\n");
    console.error(`${name} n=${n} done`);
  }
}

writeFileSync(join(here, "results.json"), JSON.stringify({ seed, sizes, tokenizers: toks.map((t) => t.id), generatedAt: new Date().toISOString(), node: process.version, failures, rows }, null, 1));

// ── summary (derived only from rows above) ──
const big = Math.max(...sizes);
const T = toks.map((t) => t.id);
const get = (d: string, f: string, t: string) => rows.find((r) => r.dataset === d && r.n === big && r.format === f)?.tokens[t];
const pct = (a?: number, b?: number) => (a === undefined || b === undefined ? "—" : `${a < b ? "" : "+"}${(((a - b) / b) * 100).toFixed(1)}%`);
const lines: string[] = [];
lines.push(`# E002 results (generated by run.ts — do not edit by hand)`, "", `seed ${seed}, sizes ${sizes.join("/")}, Node ${process.version}, tokenizers: ${T.join(", ")}`, "");
lines.push(`Round-trip failures: ${failures.length ? failures.join("; ") : "none"}`, "");
lines.push(`## A. AON vs best plain baseline = min(json-compact, csv), n=${big}, o200k_base tokens`, "");
lines.push("| dataset | json-compact | csv | yaml | aon-raw | aon (no @json) | aon | Δ aon vs best | aon-refs | best+aliases | Δ refs vs aliased | aon-context | best-context (json/csv) | Δ context |", "|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|");
for (const d of DATASET_NAMES) {
  const t = "o200k_base";
  const jc = get(d, "json-compact", t), cs = get(d, "csv", t);
  const best = Math.min(jc ?? Infinity, cs ?? Infinity);
  const ja = get(d, "json+aliases", t), ca = get(d, "csv+aliases", t);
  const bestA = Math.min(ja ?? Infinity, ca ?? Infinity);
  const bestC = Math.min(get(d, "json-context", t) ?? Infinity, get(d, "csv-context", t) ?? Infinity);
  lines.push(`| ${d} | ${jc ?? "—"} | ${cs ?? "—"} | ${get(d, "yaml", t) ?? "—"} | ${get(d, "aon-raw", t)} | ${get(d, "aon-nojson", t)} | ${get(d, "aon", t)} | ${pct(get(d, "aon", t), best)} | ${get(d, "aon-refs", t) ?? "—"} | ${Number.isFinite(bestA) ? bestA : "—"} | ${Number.isFinite(bestA) ? pct(get(d, "aon-refs", t), bestA) : "—"} | ${get(d, "aon-context", t) ?? "—"} | ${Number.isFinite(bestC) ? bestC : "—"} | ${Number.isFinite(bestC) ? pct(get(d, "aon-context", t), bestC) : "—"} |`);
}
lines.push("", `## B. Geometric-mean token ratio aon / min(json-compact, csv) per tokenizer, n=${big}, all 24 datasets`, "");
lines.push("| tokenizer | aon-raw / best | aon / best | aon / json-compact | aon < best | aon-max / best | aon-max < best |", "|---|---:|---:|---:|---:|---:|---:|");
for (const t of T) {
  const r1: number[] = [], r2: number[] = [], r3: number[] = [], r4: number[] = [];
  let wins = 0, winsMax = 0;
  for (const d of DATASET_NAMES) {
    const best = Math.min(get(d, "json-compact", t) ?? Infinity, get(d, "csv", t) ?? Infinity);
    r1.push(get(d, "aon-raw", t)! / best); r2.push(get(d, "aon", t)! / best); r3.push(get(d, "aon", t)! / get(d, "json-compact", t)!); r4.push(get(d, "aon-max", t)! / best);
    if (get(d, "aon", t)! < best) wins++;
    if (get(d, "aon-max", t)! < best) winsMax++;
  }
  const g = (a: number[]) => Math.exp(a.reduce((s, x) => s + Math.log(x), 0) / a.length).toFixed(3);
  lines.push(`| ${t} | ${g(r1)} | ${g(r2)} | ${g(r3)} | ${wins}/24 | ${g(r4)} | ${winsMax}/24 |`);
}
lines.push("", `## D. aon-max per dataset (o200k, n=${big}) — high-complexity codecs (delta, base58 uuid, implicit labels); not AI-safe`, "");
lines.push("| dataset | best baseline | aon | aon-max | Δ aon-max vs best |", "|---|---:|---:|---:|---:|");
for (const d of DATASET_NAMES) { const t = "o200k_base"; const best = Math.min(get(d, "json-compact", t) ?? Infinity, get(d, "csv", t) ?? Infinity); lines.push(`| ${d} | ${best} | ${get(d, "aon", t)} | ${get(d, "aon-max", t)} | ${pct(get(d, "aon-max", t), best)} |`); }
lines.push("", `## C. H6 fallback check: datasets where aon > json-compact × 1.01 (any tokenizer, n=${big})`, "");
const h6: string[] = [];
for (const t of T) for (const d of DATASET_NAMES) { const a = get(d, "aon", t)!, j = get(d, "json-compact", t)!; if (a > j * 1.01) h6.push(`${d} (${t}: ${pct(a, j)})`); }
lines.push(h6.length ? h6.join("; ") : "none");
writeFileSync(join(here, "summary.md"), lines.join("\n") + "\n");
console.error(`wrote results.json + summary.md; round-trip failures: ${failures.length}`);
