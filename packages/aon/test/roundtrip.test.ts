// Round-trip invariants: decode(encode(x)) ≡ x (exact, key order included) and decodeContext(p, reg) ≡ x.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { decode, decodeContext, encode, encodeContext, type AONValue } from "../src/index.ts";
// Benchmark corpus (dev-only import; the published package never depends on bench/).
import { DATASET_NAMES, generate } from "../../../bench/datasets/generators.ts";

/** Exact equality: same structure, key order, and number identity (−0 ≠ 0, NaN ≡ NaN). */
function exactEqual(a: unknown, b: unknown): boolean {
  if (typeof a === "number" && typeof b === "number") return Object.is(a, b);
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((x, i) => exactEqual(x, b[i]));
  if (a && typeof a === "object") {
    if (!b || typeof b !== "object" || Array.isArray(b)) return false;
    const ka = Object.keys(a),
      kb = Object.keys(b);
    return (
      ka.length === kb.length &&
      ka.every((k, i) => k === kb[i] && exactEqual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]))
    );
  }
  return a === b;
}

describe("benchmark corpus round-trip (24 datasets)", () => {
  for (const name of DATASET_NAMES) {
    const data = generate(name, 100, 42).data as AONValue;
    it(`${name} — target llm`, () => expect(exactEqual(decode(encode(data)), data)).toBe(true));
    it(`${name} — target machine`, () => expect(exactEqual(decode(encode(data, { target: "machine" })), data)).toBe(true));
    it(`${name} — context profile`, () => {
      const { payload, registry } = encodeContext(data, { scope: { tenant: "t" } });
      expect(exactEqual(decodeContext(payload, { registry, scope: { tenant: "t" } }), data)).toBe(true);
    });
  }
});

// Arbitrary JSON-model values plus IEEE specials and adversarial strings.
const tricky = fc.constantFrom(
  "",
  " a",
  "a ",
  "true",
  "null",
  "42",
  "-1.5e3",
  "@x",
  "%dec(1)",
  "~",
  "#c",
  "- x",
  "x: y",
  "a,b",
  '"q"',
  "[1]",
  "{a}",
  "line\nbreak",
  "tab\tx",
  "__proto__",
  "C12",
  "🙂",
  "\u0000",
);
const key = fc.oneof(fc.string({ maxLength: 8 }), tricky, fc.constantFrom("id", "name", "__proto__", "constructor", "a.b", "a-b", "@key"));
const leaf = fc.oneof(
  fc.constant(null),
  fc.boolean(),
  fc.integer(),
  fc.double(),
  fc.constantFrom(-0, NaN, Infinity, -Infinity),
  fc.string({ maxLength: 12 }),
  tricky,
);
const value = fc.letrec((tie) => ({
  v: fc.oneof(
    { depthSize: "small" },
    leaf,
    fc.array(tie("v"), { maxLength: 5 }),
    fc.dictionary(key, tie("v"), { maxKeys: 5 }),
    tie("table"),
    tie("nestedTable"),
    tie("subTable"),
    tie("groupWithSub"),
  ),
  table: fc
    .integer({ min: 1, max: 6 })
    .chain((n) =>
      fc.array(fc.dictionary(fc.constantFrom("a", "b", "c", "d"), leaf, { minKeys: 1, maxKeys: 4 }), { minLength: n, maxLength: n }),
    ),
  // Tables with an array-of-objects column (exercises sub-tables, including empty arrays, null and absent cells).
  subTable: fc.integer({ min: 1, max: 5 }).chain((n) =>
    fc.array(
      fc.record(
        {
          id: leaf,
          items: fc.oneof(
            fc.constant(null),
            fc.array(fc.dictionary(fc.constantFrom("a", "b", "c"), fc.oneof(leaf, tricky), { minKeys: 1, maxKeys: 3 }), { maxLength: 4 }),
          ),
        },
        { requiredKeys: ["id"] },
      ),
      { minLength: n, maxLength: n },
    ),
  ),
  // Groups that contain arrays of objects (exercises sub-tables inside column groups, ADR-016).
  groupWithSub: fc.integer({ min: 1, max: 4 }).chain((n) =>
    fc.array(
      fc.record({
        id: leaf,
        g: fc.record({
          x: leaf,
          list: fc.oneof(
            fc.constant(null),
            fc.array(fc.dictionary(fc.constantFrom("p", "q"), fc.oneof(leaf, tricky), { minKeys: 1, maxKeys: 2 }), { maxLength: 3 }),
          ),
        }),
      }),
      { minLength: n, maxLength: n },
    ),
  ),
  // Tables whose rows share a nested object shape (exercises nested column groups and their leaf codecs).
  nestedTable: fc.integer({ min: 1, max: 6 }).chain((n) =>
    fc.array(fc.record({ id: leaf, g: fc.record({ x: leaf, inner: fc.record({ y: leaf, z: fc.constantFrom("const", "k") }) }) }), {
      minLength: n,
      maxLength: n,
    }),
  ),
})).v as fc.Arbitrary<AONValue>;

describe("property: decode(encode(x)) ≡ x", () => {
  it("llm target", () =>
    fc.assert(
      fc.property(value, (x) => exactEqual(decode(encode(x)), x)),
      { numRuns: 3000 },
    ));
  it("machine target", () =>
    fc.assert(
      fc.property(value, (x) => exactEqual(decode(encode(x, { target: "machine" })), x)),
      { numRuns: 3000 },
    ));
  it("encoding is deterministic", () =>
    fc.assert(
      fc.property(value, (x) => encode(x) === encode(structuredClone(x))),
      { numRuns: 500 },
    ));
});
