// Output fingerprint of the encoder across the benchmark corpus (both targets + context profile).
// Performance work must keep this identical: node bench/perf/fingerprint.ts > before.txt … diff before.txt after.txt
import { createHash } from "node:crypto";
import { encode, encodeContext, type AONValue } from "@aon-format/aon";
import { DATASET_NAMES, generate } from "../datasets/generators.ts";

for (const name of DATASET_NAMES) {
  for (const n of [10, 100, 1000]) {
    const data = generate(name, n, 42).data as AONValue;
    const h = createHash("sha256");
    h.update(encode(data))
      .update("\u0000")
      .update(encode(data, { target: "machine" }))
      .update("\u0000");
    h.update(encode(data, { codecs: false, refs: false, types: false, jsonFallback: false })).update("\u0000");
    h.update(encodeContext(data, { scope: { tenant: "t" } }).payload);
    console.log(`${name} ${n} ${h.digest("hex").slice(0, 16)}`);
  }
}
