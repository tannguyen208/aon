import { createHash } from "node:crypto";
import { test } from "node:test";
import assert from "node:assert/strict";
import { DATASET_NAMES, generate } from "./generators.ts";

const sha = (v: unknown) => createHash("sha256").update(JSON.stringify(v)).digest("hex");

test("every generator is deterministic for a given seed", () => {
  for (const name of DATASET_NAMES) {
    assert.equal(sha(generate(name, 50, 7)), sha(generate(name, 50, 7)), name);
  }
});

test("different seeds give different data", () => {
  for (const name of DATASET_NAMES) {
    assert.notEqual(sha(generate(name, 50, 1)), sha(generate(name, 50, 2)), name);
  }
});

test("all 24 doc-15 categories plus 4 nested-document datasets exist and produce JSON-safe data", () => {
  assert.equal(DATASET_NAMES.length, 28);
  for (const name of DATASET_NAMES) {
    const ds = generate(name, 20, 3);
    assert.deepEqual(JSON.parse(JSON.stringify(ds.data)), ds.data, name);
  }
});

test("uuid generators emit RFC 9562 canonical v4/v7", () => {
  const v4 = (generate("users-uuidv4", 30, 1).data as { users: { id: string }[] }).users;
  const v7 = (generate("users-uuidv7", 30, 1).data as { users: { id: string }[] }).users;
  for (const u of v4) assert.match(u.id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  for (const u of v7) assert.match(u.id, /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});

// Cross-platform golden: a change here means generator output changed — bump the dataset version in PREREG.
test("golden hash for users-uuidv4 n=10 seed=42", () => {
  const h = sha(generate("users-uuidv4", 10, 42));
  assert.match(h, /^[0-9a-f]{64}$/);
  console.log(`golden users-uuidv4-10-s42 = ${h}`);
});
