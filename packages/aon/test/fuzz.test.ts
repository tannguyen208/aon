// Mutation fuzzing of the decoder (doc 14, T1–T20). Valid AON documents from the benchmark corpus and spec-style
// samples are mutated at random. For every mutant:
//   1. decode either returns a value or throws AONError — never another exception type (no TypeError, RangeError…);
//   2. each decode finishes quickly (no catastrophic backtracking or expansion past the limits);
//   3. whatever decodes is stable: decode(encode(v)) ≡ v.
// Default budget is a few seconds so it runs in CI. Long run (doc 18 definition of done: 10 minutes):
//   AON_FUZZ_MS=600000 npx vitest run test/fuzz.test.ts
// A failure prints the seed and saves the mutant to the OS temp directory; replay with AON_FUZZ_SEED=<seed>.
import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { AONError, decode, encode, type AONValue } from "../src/index.ts";
import { DATASET_NAMES, generate } from "../../../bench/datasets/generators.ts";

const BUDGET_MS = Number(process.env.AON_FUZZ_MS ?? 4000);
const SEED = Number(process.env.AON_FUZZ_SEED ?? Date.now() % 2 ** 31);
const SLOW_MS = 1000;
const LIMITS = { maxDocumentLength: 1 << 20, maxArrayLength: 50_000, maxTotalValues: 500_000, maxStringLength: 1 << 16 };

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 2 ** 32;
  };
}

const samples: string[] = [
  "users: @table(3) id=seq(1,1),name,active=true\nAn\nBinh\nChi",
  "apps: @table(2) name,spec{replicas,containers[]{image,port}}\napi,2,[api:1.0,8080|sidecar:2,9090]\nweb,1,[]",
  "@aon 0.1 codecs=delta,rle\npts: @table(4) x=delta(10;1,2,-3;1),y\na\nb\nc\nd",
  't: @table(2) "__proto__",b:decimal\n1,2.50\n2,3.10',
  'j: @json {"a":[1,2,{"b":null}],"c":"x"}',
  "m: @table(2) @key,v\nk1,1\nk2,2",
  "o:\n  a: 1\n  b:\n    - x\n    - 2\n    - @list(2) 1,2\n  c: %f64(NaN)",
  "c: @table(3) @:C,id:uuid,name\n6f1e2d3c-0000-4000-8000-000000000001,a\n6f1e2d3c-0000-4000-8000-000000000002,b\n6f1e2d3c-0000-4000-8000-000000000003,c\no: @table(2) c:ref(C)\nC2\nC1",
  "ts: @table(3) t:datetime=seq(2026-01-01T00:00:00Z,60s),v\n1\n2\n3",
  'f: @table(3) code=fmt("A-{:03}",seq(1,1)),k=cycle(x,y)\n\n\n',
];
for (const name of DATASET_NAMES) {
  const data = generate(name, 6, 7).data as AONValue;
  samples.push(encode(data), encode(data, { target: "machine" }));
}

const TOKENS = [
  ",",
  "|",
  "[",
  "]",
  "{",
  "}",
  ":",
  "=",
  "@",
  "~",
  '"',
  "\\",
  "\n",
  "  ",
  "-",
  "#",
  "%",
  "(",
  ")",
  "@table(",
  "@list(",
  "@json ",
  "seq(",
  "ref(",
  "null",
  "999999999",
  "-0",
  "1e309",
  "\u0000",
  "🙂",
  "\t",
  " ",
];

function mutate(doc: string, r: () => number): string {
  let d = doc;
  const n = 1 + Math.floor(r() * 4);
  for (let m = 0; m < n; m++) {
    const at = Math.floor(r() * (d.length + 1));
    const op = Math.floor(r() * 8);
    if (op === 0) d = d.slice(0, at) + d.slice(at + 1 + Math.floor(r() * 3));
    else if (op === 1) d = d.slice(0, at) + TOKENS[Math.floor(r() * TOKENS.length)] + d.slice(at);
    else if (op === 2) d = d.slice(0, at) + String.fromCharCode(32 + Math.floor(r() * 95)) + d.slice(at + 1);
    else if (op === 3 || op === 4) {
      const lines = d.split("\n");
      const i = Math.floor(r() * lines.length);
      const j = Math.floor(r() * lines.length);
      if (op === 3) lines.splice(i, 0, lines[j]!);
      else [lines[i], lines[j]] = [lines[j]!, lines[i]!];
      d = lines.join("\n");
    } else if (op === 5) d = d.replace(/\((\d+)\)/, () => `(${[0, 1, 2, 10 ** 6, 10 ** 9, 2 ** 53][Math.floor(r() * 6)]})`);
    else if (op === 6) d = d.replace(/\d+/, () => String(Math.floor(r() * 10 ** (1 + Math.floor(r() * 12)))));
    else d = d.slice(0, at) + d.slice(at, at + 20).repeat(1 + Math.floor(r() * 3)) + d.slice(at + 20);
  }
  return d;
}

/** Keeps the failing mutant on disk (long runs print a lot) and returns a readable error. */
function failure(kind: string, doc: string, run: number): Error {
  const file = join(tmpdir(), `aon-fuzz-${SEED}-${run}.txt`);
  writeFileSync(file, doc, "utf8");
  return new Error(`${kind}\nseed=${SEED} run=${run}\nmutant saved to ${file}\n${JSON.stringify(doc).slice(0, 2000)}`);
}

function timeDecode(doc: string): number {
  const t0 = performance.now();
  try {
    decode(doc, { limits: LIMITS });
  } catch {
    // timing only
  }
  return performance.now() - t0;
}

function same(a: unknown, b: unknown): boolean {
  if (typeof a === "number" && typeof b === "number") return Object.is(a, b);
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((x, i) => same(x, b[i]));
  if (a && typeof a === "object") {
    if (!b || typeof b !== "object" || Array.isArray(b)) return false;
    const ka = Object.keys(a);
    const kb = Object.keys(b);
    return ka.length === kb.length && ka.every((k, i) => k === kb[i] && same((a as never)[k], (b as never)[k]));
  }
  return a === b;
}

describe("decoder mutation fuzzing", () => {
  it(`only AONError, bounded time, stable round-trip (seed ${SEED}, ${BUDGET_MS} ms)`, { timeout: BUDGET_MS + 60_000 }, () => {
    const r = rng(SEED);
    const end = Date.now() + BUDGET_MS;
    let runs = 0;
    let decoded = 0;
    while (Date.now() < end) {
      const doc = mutate(samples[Math.floor(r() * samples.length)]!, r);
      runs++;
      const t0 = performance.now();
      let v: unknown;
      let ok = false;
      try {
        v = decode(doc, { limits: LIMITS });
        ok = true;
      } catch (e) {
        if (!(e instanceof AONError)) throw failure(`non-AONError ${(e as Error)?.name}: ${(e as Error)?.message}`, doc, runs);
      }
      const dt = performance.now() - t0;
      // A single slow sample can be GC or machine noise: fail only if it stays slow when timed again.
      if (dt > SLOW_MS && Math.min(timeDecode(doc), timeDecode(doc)) > SLOW_MS) throw failure(`slow decode ${dt.toFixed(0)} ms`, doc, runs);
      if (ok) {
        decoded++;
        let again: unknown;
        try {
          again = decode(encode(v as AONValue));
        } catch (e) {
          throw failure(`re-encode failed: ${(e as Error)?.message}`, doc, runs);
        }
        if (!same(again, v)) throw failure("unstable round-trip", doc, runs);
      }
    }
    console.log(`fuzz: ${runs} mutants, ${decoded} decoded, seed ${SEED}`);
    expect(runs).toBeGreaterThan(100);
  });
});
