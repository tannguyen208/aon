// Encoder output shape: codecs are chosen only when exactly applicable, and output is canonical.
import { describe, expect, it } from "vitest";
import { decode, encode } from "../src/index.ts";

describe("encode", () => {
  it("emits a table with constant and seq columns", () => {
    const data = { users: ["An", "Binh", "Chi"].map((name, i) => ({ id: i + 1, name, active: true })) };
    expect(encode(data)).toBe("users: @table(3) id=seq(1,1),name,active=true\nAn\nBinh\nChi");
  });

  it("does not infer a sequence from partial patterns", () => {
    const out = encode({ t: [{ v: 1 }, { v: 2 }, { v: 4 }] });
    expect(out).not.toContain("seq(");
  });

  it("uses typed decimal columns to drop quotes, preserving scale", () => {
    const data = { p: [{ amount: "28.4400" }, { amount: "3.10" }, { amount: "0.5" }] };
    const out = encode(data);
    expect(out).toContain("amount:decimal");
    expect(decode(out)).toEqual(data);
  });

  it("falls back to @json for irregular subtrees when that is shorter", () => {
    const data = { x: [{ a: [1, { b: [2, { c: 3 }] }] }, 5, "s", [true]] };
    expect(encode(data)).toContain("x: @json ");
    expect(decode(encode(data))).toEqual(data);
  });

  it("uses column groups for uniform nested objects and JSON cells otherwise", () => {
    const data = { repos: [0, 1, 2].map((i) => ({ id: i * 3, owner: { login: `u${i}`, type: "User" }, topics: i ? ["ai"] : [] })) };
    const out = encode(data);
    expect(out).toContain("owner{login");
    expect(out).toContain(",type=User}");
    expect(out).toContain('["ai"]');
    expect(decode(out)).toEqual(data);
  });

  it("nests column groups through several object levels (ADR-014)", () => {
    const data = {
      orders: ["Hanoi", "Hue", "Da Nang"].map((city, i) => ({
        id: `A${i * 7}x`,
        shipping: {
          method: i ? "standard" : "express",
          address: { city, geo: { lat: 10 + i * 0.37, lng: 106 - i * 0.11 }, country: "VN" },
        },
      })),
    };
    const out = encode(data);
    expect(out).toContain("shipping{method,address{city,geo{lat,lng},country=VN}}");
    expect(out).not.toContain('{"');
    expect(decode(out)).toEqual(data);
  });

  it("writes arrays of objects as sub-tables (ADR-015)", () => {
    const data = {
      orders: [
        {
          id: "A-1",
          items: [
            { sku: "S1", qty: 2, price: "10.50" },
            { sku: "S2", qty: 1, price: "3.00" },
          ],
        },
        { id: "B-7", items: [] },
        { id: "C-3", items: [{ sku: "S9", qty: 5, price: "1.25" }] },
      ],
    };
    const out = encode(data);
    expect(out).toContain("items[]{sku,qty,price:decimal}");
    expect(out).toContain("[S1,2,10.50|S2,1,3.00]");
    expect(out).not.toContain('"sku"');
    expect(decode(out)).toEqual(data);
  });

  it("nests sub-tables and quotes structural characters inside them", () => {
    const data = {
      depts: ["Design", "Survey"].map((d, i) => ({
        name: d,
        teams: [
          {
            lead: "An | lead",
            members: [
              { name: "x,y", skills: ["CAD", "BIM"] },
              { name: "[z]", skills: [] },
            ],
          },
          { lead: `L${i}`, members: [] },
        ],
      })),
    };
    const out = encode(data);
    expect(out).toContain("teams[]{lead,members[]{name,skills}}");
    expect(decode(out)).toEqual(data);
  });

  it("puts sub-tables inside column groups (ADR-016)", () => {
    const data = {
      items: ["api", "web", "auth"].map((app, i) => ({
        kind: "Deployment",
        metadata: { name: app, labels: { app } },
        spec: {
          replicas: i + 1,
          template: {
            spec: {
              containers: [
                { name: app, image: `r/${app}:1.${i}`, ports: [{ containerPort: 8080 + i }], env: [{ name: "LOG", value: "info" }] },
              ],
            },
          },
        },
      })),
    };
    const out = encode(data);
    expect(out).toContain("spec{replicas=seq(1,1),template{spec{containers[]{name,image,ports[]{containerPort},env[]{name,value}}}}}");
    expect(out).not.toContain('"containerPort"');
    expect(decode(out)).toEqual(data);
  });

  it("quotes header-embedded constants and cycle values that contain brackets or quotes (fuzz finding)", () => {
    for (const s of ["Re)port 1", "a(b", "x]y", "{z", 'q"r', "p|q", "(ok)"]) {
      const constCol = { t: [0, 1, 2].map((i) => ({ i, c: s, d: "tail" })) };
      expect(decode(encode(constCol))).toEqual(constCol);
      const cycleCol = { t: [0, 1, 2, 3].map((i) => ({ i, c: i % 2 ? s : "plain", d: "tail" })) };
      expect(decode(encode(cycleCol))).toEqual(cycleCol);
    }
  });

  it("falls back to JSON cells when nested shapes differ between rows", () => {
    const data = { t: [{ g: { a: { b: 1 } } }, { g: { a: 2 } }, { g: { a: { b: 3 } } }] };
    const out = encode(data);
    expect(out).not.toContain("g{");
    expect(decode(out)).toEqual(data);
  });

  it("encodes maps of uniform objects as keyed tables", () => {
    const data = { inv: { k1: { q: 1, l: "A" }, k2: { q: 5, l: "B" }, k3: { q: 2, l: "A" } } };
    const out = encode(data);
    expect(out.startsWith("inv: @table(3) @key")).toBe(true);
    expect(decode(out)).toEqual(data);
  });

  it("keyed tables round-trip typed keys in both targets", () => {
    const keys = ["6f1e2d3c-0000-4000-8000-000000000001", "6f1e2d3c-0000-4000-8000-000000000002", "6f1e2d3c-0000-4000-8000-0000000000ff"];
    const data = { m: Object.fromEntries(keys.map((k, i) => [k, { q: i * 5 + 1, tag: ["x", "y", "z"][i]! }])) };
    for (const target of ["llm", "machine"] as const) expect(decode(encode(data, { target }))).toEqual(data);
  });

  it("self-contained references alias repeated foreign keys", () => {
    const ids = ["6f1e2d3c-0000-4000-8000-000000000001", "6f1e2d3c-0000-4000-8000-000000000002"];
    const data = {
      customers: ids.map((id, i) => ({ id, name: `c${i}` })),
      orders: [0, 1, 1, 0].map((c, i) => ({ n: i * 2, customer: ids[c]! })),
    };
    const out = encode(data);
    expect(out).toContain("@:C,id:uuid");
    expect(out).toContain("customer:ref(C)");
    expect(decode(out)).toEqual(data);
  });

  it("machine target declares non-core codecs in the header", () => {
    // random walk (LCG-driven): not periodic, not a sequence → delta applies only in the machine target
    let s = 7,
      x = 100000;
    const data = {
      pts: Array.from(
        { length: 50 },
        () => (
          (s = (s * 1103515245 + 12345) % 2147483648),
          (x += (s % 7) - 3),
          { x: `${Math.floor(x / 1000)}.${String(x % 1000).padStart(3, "0")}` }
        ),
      ),
    };
    const out = encode(data, { target: "machine" });
    expect(out.split("\n")[0]).toMatch(/^@aon 0\.1 codecs=/);
    expect(decode(out)).toEqual(data);
  });

  it("llm target never uses high-complexity codecs", () => {
    const data = {
      u: Array.from({ length: 20 }, (_, i) => ({ id: `6f1e2d3c-0000-4000-8000-${String(i).padStart(12, "0")}`, v: (i * i) % 7 })),
    };
    const out = encode(data);
    expect(out).not.toMatch(/uuid58|hex64|delta\(|=rows/);
  });

  it("root scalars, arrays and empty containers", () => {
    for (const v of [42, "hi", null, [], {}, [1, "a"], [[1], [2]]]) expect(decode(encode(v as never))).toEqual(v);
  });
});
