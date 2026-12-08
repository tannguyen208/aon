import { test } from "node:test";
import assert from "node:assert/strict";
import { wilson, mcnemarExact, pairedBootstrapCI, holm, cpca } from "./stats.ts";
import { extractAnswer, grade } from "./grade.ts";
import { generateQuestions, EVAL_DATASETS } from "./questions.ts";
import { generate } from "../datasets/generators.ts";

test("wilson interval matches reference values", () => {
  const [lo, hi] = wilson(50, 100);
  assert.ok(Math.abs(lo - 0.4038) < 1e-3 && Math.abs(hi - 0.5962) < 1e-3);
});

test("exact McNemar: symmetric discordance gives p=1; 0 vs 10 gives 2/1024", () => {
  assert.equal(mcnemarExact(5, 5), 1);
  assert.ok(Math.abs(mcnemarExact(0, 10) - 2 / 1024) < 1e-12);
});

test("paired bootstrap CI brackets the true difference and is deterministic", () => {
  const a = Array.from({ length: 200 }, (_, i) => (i % 10 < 8 ? 1 : 0));
  const b = Array.from({ length: 200 }, (_, i) => (i % 10 < 7 ? 1 : 0));
  const ci = pairedBootstrapCI(a, b);
  assert.ok(ci[0] <= 0.1 && ci[1] >= 0.1);
  assert.deepEqual(ci, pairedBootstrapCI(a, b));
});

test("holm adjusts monotonically", () => {
  assert.deepEqual(holm([0.01, 0.04, 0.03]), [0.03, 0.06, 0.06]);
});

test("cpca", () => {
  assert.equal(cpca(1_000_000, 0, 10, { inputPerMTok: 4, outputPerMTok: 20 }), 0.4);
  assert.equal(cpca(1, 1, 0, { inputPerMTok: 1, outputPerMTok: 1 }), Infinity);
});

test("answer extraction takes the last answer object", () => {
  assert.equal(extractAnswer('thinking {"answer": 1} ... final {"answer": "C12"}'), "C12");
  assert.equal(extractAnswer("no json"), null);
});

test("numeric grading is exact on decimal value, not lexical form", () => {
  const q = { id: "x", dataset: "d", type: "sum" as const, text: "", answer: "28.4400", numeric: true };
  assert.equal(grade(q, '{"answer": 28.44}'), "correct");
  assert.equal(grade(q, '{"answer": "28.441"}'), "wrong");
  assert.equal(grade(q, "nothing"), "unparseable");
});

test("question ground truth is independently re-derivable (relational join)", () => {
  const data = generate("relational-fk", 100, 42).data as {
    customers: { id: string; name: string }[];
    orders: { id: string; customerId: string }[];
  };
  const qs = generateQuestions("relational-fk", data, 40, 43).filter((q) => q.type === "join");
  assert.ok(qs.length > 0);
  for (const q of qs) {
    const orderId = /order ([0-9a-f-]{36})/.exec(q.text)![1];
    const order = data.orders.find((o) => o.id === orderId)!;
    assert.equal(q.answer, data.customers.find((c) => c.id === order.customerId)!.name);
  }
});

test("question generation is deterministic and produces unique questions for all eval datasets", () => {
  for (const ds of EVAL_DATASETS) {
    const data = generate(ds, 100, 42).data;
    const a = generateQuestions(ds, data as never, 30, 1),
      b = generateQuestions(ds, data as never, 30, 1);
    assert.deepEqual(a, b, ds);
    assert.equal(new Set(a.map((q) => q.text)).size, a.length, ds);
  }
});
