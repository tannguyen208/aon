// DISPOSABLE FEASIBILITY EXPERIMENT — not production code.
// Measures token counts (OpenAI o200k_base / cl100k_base via js-tiktoken) for candidate
// representations. OpenAI tokenizers undercount Claude tokens; these numbers are NOT valid for Claude.
// Seeded PRNG for reproducibility. AON strings are hand-built in draft syntax (doc 05).
import { getEncoding } from "js-tiktoken";

const encs = { o200k: getEncoding("o200k_base"), cl100k: getEncoding("cl100k_base") };
const tok = (s) => Object.fromEntries(Object.entries(encs).map(([k, e]) => [k, e.encode(s).length]));

// mulberry32
let seed = 0xA0A0;
const rnd = () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const hex = (n) => Array.from({ length: n }, () => Math.floor(rnd() * 16).toString(16)).join("");
const uuid4 = () => { const h = hex(32).split(""); h[12] = "4"; h[16] = "89ab"[Math.floor(rnd() * 4)]; const s = h.join(""); return `${s.slice(0,8)}-${s.slice(8,12)}-${s.slice(12,16)}-${s.slice(16,20)}-${s.slice(20)}`; };
let t7 = 1765000000000;
const uuid7 = () => { t7 += Math.floor(rnd() * 50); const ts = t7.toString(16).padStart(12, "0"); const r = hex(20).split(""); r[0] = "7"; r[4] = "89ab"[Math.floor(rnd()*4)]; const s = ts + r.join(""); return `${s.slice(0,8)}-${s.slice(8,12)}-${s.slice(12,16)}-${s.slice(16,20)}-${s.slice(20)}`; };
const pick = (a) => a[Math.floor(rnd() * a.length)];

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const toB58 = (h) => { let n = BigInt("0x" + h), o = ""; while (n > 0n) { o = B58[Number(n % 58n)] + o; n /= 58n; } return o; };
const toB64u = (h) => Buffer.from(h, "hex").toString("base64url");
const toB85 = (h) => { const b = Buffer.from(h, "hex"); const A = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz!#$%&()*+-;<=>?@^_`{|}~"; let o = ""; for (let i = 0; i < 16; i += 4) { let v = b.readUInt32BE(i); let c = ""; for (let j = 0; j < 5; j++) { c = A[v % 85] + c; v = Math.floor(v / 85); } o += c; } return o; };

const out = {};
// 1. UUID representations, 1000 ids joined by newline; tokens per id
for (const [label, gen] of [["v4", uuid4], ["v7", uuid7]]) {
  const ids = Array.from({ length: 1000 }, gen);
  const reps = {
    canonical: ids, hex32: ids.map((u) => u.replace(/-/g, "")),
    base64url: ids.map((u) => toB64u(u.replace(/-/g, ""))), base58: ids.map((u) => toB58(u.replace(/-/g, ""))),
    base85: ids.map((u) => toB85(u.replace(/-/g, ""))), alias_U: ids.map((_, i) => "U" + (i + 1)),
  };
  out[`uuid_${label}_tokens_per_id_and_chars`] = Object.fromEntries(Object.entries(reps).map(([k, arr]) => {
    const t = tok(arr.join("\n")); return [k, { chars: arr[0].length, o200k: +(t.o200k / 1000).toFixed(2), cl100k: +(t.cl100k / 1000).toFixed(2) }];
  }));
}

const csv = (rows) => [Object.keys(rows[0]).join(","), ...rows.map((r) => Object.values(r).join(","))].join("\n");
// Draft AON table: count-delimited, rows NOT indented, "," delimiter (chosen from delim.mjs measurements).
const table = (key, cols, rows) => `${key}: @table(${rows.length}) ${cols.join(",")}\n` + rows.map((r) => r.join(",")).join("\n");

// 2. Users (uniform, random v4 ids, enum dept, constant active)
const N = 1000;
const depts = ["Engineering", "QualityAssurance", "Management", "Sales", "Support"];
const users = Array.from({ length: N }, (_, i) => ({ id: uuid4(), name: `user${i + 1}`, department: pick(depts), active: true, score: Math.floor(rnd() * 100) }));
out.users_1000 = {
  json_pretty: tok(JSON.stringify(users, null, 2)),
  json_compact: tok(JSON.stringify(users)),
  csv: tok(csv(users)),
  aon_table_raw: tok(table("users", ["id", "name", "department", "active", "score"], users.map((u) => [u.id, u.name, u.department, u.active, u.score]))),
  aon_table_const: tok(table("users", ["id:uuid", "name", "department", "active=true", "score"], users.map((u) => [u.id, u.name, u.department, u.score]))),
  aon_table_const_dict: tok(table("users", ["id:uuid", "name", `department:dict(${depts.join(",")})`, "active=true", "score"], users.map((u) => [u.id, u.name, depts.indexOf(u.department), u.score]))),
  aon_context_ids_in_registry: tok(table("users", ["@:U", "name", "department", "active=true", "score"], users.map((u, i) => ["U" + (i + 1), u.name, u.department, u.score]))),
  json_compact_ids_removed: tok(JSON.stringify(users.map(({ id, ...r }) => r))),
};

// 3. Relational orders with FK uuids repeated (200 customers, 1000 orders)
const customers = Array.from({ length: 200 }, (_, i) => ({ id: uuid4(), name: `cust${i + 1}` }));
const orders = Array.from({ length: 1000 }, () => ({ id: uuid4(), customerId: pick(customers).id, status: pick(["done", "pending", "error"]), total: (Math.floor(rnd() * 100000) / 100).toFixed(2) }));
const cIdx = new Map(customers.map((c, i) => [c.id, "C" + (i + 1)]));
const fkAliased = orders.map((o) => ({ ...o, customerId: cIdx.get(o.customerId) }));
const custWithAlias = customers.map((c, i) => ({ ref: "C" + (i + 1), id: c.id, name: c.name }));
out.relational = {
  json_compact: tok(JSON.stringify({ customers, orders })),
  csv_two_tables: tok(csv(customers) + "\n\n" + csv(orders)),
  json_fk_aliases_selfcontained: tok(JSON.stringify({ customers: custWithAlias, orders: fkAliased })),
  csv_fk_aliases_selfcontained: tok(csv(custWithAlias) + "\n\n" + csv(fkAliased)),
  aon_raw: tok(table("customers", ["id", "name"], customers.map((c) => [c.id, c.name])) + "\n" + table("orders", ["id", "customerId", "status", "total"], orders.map((o) => [o.id, o.customerId, o.status, o.total]))),
  aon_refs_selfcontained: tok(table("customers", ["@:C", "id:uuid", "name"], customers.map((c, i) => ["C" + (i + 1), c.id, c.name])) + "\n" + table("orders", ["id:uuid", "customerId:ref(C)", "status", "total:decimal"], fkAliased.map((o) => [o.id, o.customerId, o.status, o.total]))),
  aon_context_all_ids_in_registry: tok(table("customers", ["@:C", "name"], customers.map((c, i) => ["C" + (i + 1), c.name])) + "\n" + table("orders", ["@:O", "customerId:ref(C)", "status", "total:decimal"], fkAliased.map((o, i) => ["O" + (i + 1), o.customerId, o.status, o.total]))),
};

// 4. Sequence + constant: stations
const stations = Array.from({ length: 101 }, (_, i) => ({ distance: i * 20, elevation: Math.floor(rnd() * 500), type: "pier" }));
out.stations_101 = {
  json_compact: tok(JSON.stringify({ stations })),
  csv: tok(csv(stations)),
  aon_table_raw: tok(table("stations", ["distance", "elevation", "type"], stations.map((s) => [s.distance, s.elevation, s.type]))),
  aon_seq_const: tok(table("stations", ["distance=seq(0,20)", "elevation", "type=pier"], stations.map((s) => [s.elevation]))),
};

// 5. Coordinates: raw vs delta (fixed-point 3 decimals)
let x = -33373.334; const xs = Array.from({ length: 500 }, () => (x = +(x + (Math.floor(rnd() * 7) - 3) / 1000).toFixed(3)));
const deltas = xs.slice(1).map((v, i) => Math.round((v - xs[i]) * 1000));
out.coords_500 = { raw_list: tok(xs.join(",")), delta: tok(`x=delta(${xs[0]};${deltas.join(",")};0.001)`) };

console.log(JSON.stringify(out, null, 1));
