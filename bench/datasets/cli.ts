// Usage: node datasets/cli.ts [--seed 42] [--n 100,1000] [--only name1,name2] [--out datasets/out]
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DATASET_NAMES, generate } from "./generators.ts";

const arg = (k: string, d: string) => {
  const i = process.argv.indexOf(`--${k}`);
  return i >= 0 ? process.argv[i + 1]! : d;
};
const seed = Number(arg("seed", "42"));
const sizes = arg("n", "100,1000").split(",").map(Number);
const only = arg("only", "");
const out = arg("out", "datasets/out");
const names = only ? only.split(",") : DATASET_NAMES;

mkdirSync(out, { recursive: true });
const manifest: Array<{ file: string; name: string; n: number; seed: number; sha256: string; bytes: number }> = [];
for (const name of names) {
  for (const n of sizes) {
    const ds = generate(name, n, seed);
    const text = JSON.stringify(ds);
    const file = `${name}-${n}-s${seed}.json`;
    writeFileSync(join(out, file), text);
    manifest.push({ file, name, n, seed, sha256: createHash("sha256").update(text).digest("hex"), bytes: Buffer.byteLength(text) });
  }
}
writeFileSync(join(out, "manifest.json"), JSON.stringify(manifest, null, 2));
console.log(`wrote ${manifest.length} datasets to ${out}`);
