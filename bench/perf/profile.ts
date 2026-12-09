// CPU profile helper: node --cpu-prof --cpu-prof-dir=<dir> bench/perf/profile.ts <dataset> <n> <encode|decode> [iterations]
import { decode, encode, type AONValue } from "@aon-format/aon";
import { generate } from "../datasets/generators.ts";

const [name = "timeseries", n = "10000", op = "decode", iters = "40"] = process.argv.slice(2);
const data = generate(name, Number(n), 42).data as AONValue;
const text = encode(data);
let sink = 0;
for (let i = 0; i < Number(iters); i++) sink += op === "encode" ? encode(data).length : JSON.stringify(decode(text)).length & 1;
console.log(name, op, sink > -1 ? "ok" : "");
