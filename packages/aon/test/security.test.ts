// Threat-model regressions (docs/planning/14_SECURITY_THREAT_MODEL.md). Each test names its threat id.
import { describe, expect, it } from "vitest";
import { AONError, createRegistry, decode, decodeContext, encode, encodeContext, validate } from "../src/index.ts";

const code = (fn: () => unknown) => {
  try {
    fn();
    return "no error";
  } catch (e) {
    return e instanceof AONError ? e.code : `non-AON error: ${String(e)}`;
  }
};

describe("decoder limits", () => {
  it("T1 expansion bombs are rejected before allocation", () => {
    expect(code(() => decode("x: @table(1000000000000) a=1"))).toBe("AON_E_LIMIT_ARRAY_LENGTH");
    expect(code(() => decode("x: @list(99999999999999999999)"))).toBe("AON_E_LIMIT_ARRAY_LENGTH");
    expect(
      code(() => decode("x: @table(900000) a=1,b=2,c=3,d=4,e=5,f=6,g=7,h=8,i=9,j=10,k=11,l=12", { limits: { maxTotalValues: 1_000_000 } })),
    ).toBe("AON_E_LIMIT_TOTAL_VALUES");
  });
  it("T1 string expansion through codecs, prefix and constants is bounded (maxExpandedLength)", () => {
    const big = "x".repeat(100_000);
    const rows = 2_000; // 0.1 MB of document → 200 M characters without the limit
    const bombs = [
      `t: @table(${rows}) c=fmt("${big}{}",seq(1,1))`,
      `t: @table(${rows}) c="${big}"`,
      `t: @table(${rows}) c=cycle("${big}","y")`,
      `t: @table(${rows}) c prefix="${big}"\n` + Array.from({ length: rows }, (_, i) => `a${i}`).join("\n"),
      `t: @table(${rows}) g{c prefix="${big}"}\n` + Array.from({ length: rows }, (_, i) => `a${i}`).join("\n"),
    ];
    for (const d of bombs) expect(code(() => decode(d, { limits: { maxExpandedLength: 10_000_000 } }))).toBe("AON_E_LIMIT_TOTAL_VALUES");
    // ordinary documents stay far below the default
    expect(decode(`t: @table(${rows}) c="${"x".repeat(100)}"`)).toBeTruthy();
  });
  it("T3 key length is bounded everywhere keys appear (maxKeyLength)", () => {
    const long = "k".repeat(2000);
    const docs = [
      `${long}: 1`,
      `"${long}": 1`,
      `t: @table(1) ${long}\n1`,
      `j: @json {"${long}":1}`,
      `m: @table(2) @key,v\n${long},1\nb,2`,
      `t: @table(1) g{${long}}\n1`,
    ];
    for (const d of docs) expect(code(() => decode(d))).toBe("AON_E_LIMIT_STRING_LENGTH");
    expect(decode(`${long}: 1`, { limits: { maxKeyLength: 5000 } })).toEqual({ [long]: 1 });
  });
  it("T9 dictionaries, header field specs and alias namespaces are bounded", () => {
    const dict = Array.from({ length: 5000 }, (_, i) => `v${i}`).join(",");
    expect(code(() => decode(`@aon 0.1 codecs=dict\nt: @table(1) c:dict(${dict})\n0`))).toBe("AON_E_LIMIT_ARRAY_LENGTH");
    const fields = Array.from({ length: 1100 }, (_, i) => `f${i}`).join(",");
    expect(code(() => decode(`t: @table(1) ${fields}\n${"1,".repeat(1099)}1`))).toBe("AON_E_LIMIT_ARRAY_LENGTH");
    const nested = `t: @table(1) g{${Array.from({ length: 1100 }, (_, i) => `f${i}`).join(",")}}\n${"1,".repeat(1099)}1`;
    expect(code(() => decode(nested))).toBe("AON_E_LIMIT_ARRAY_LENGTH");
    // commas inside codec arguments and quoted strings do not count as fields
    expect(
      decode(`t: @table(4) c=cycle(${Array.from({ length: 2 }, (_, i) => `"a,b${i}"`).join(",")})`, { limits: { maxHeaderFieldSpecs: 1 } }),
    ).toBeTruthy();
    const uuid = (i: number) => `6f1e2d3c-0000-4000-8000-${String(i).padStart(12, "0")}`;
    const ns = Array.from({ length: 3 }, (_, t) => `t${t}: @table(1) @:${"ABC"[t]},id:uuid\n${"ABC"[t]}1,${uuid(t)}`).join("\n");
    expect(code(() => decode(ns, { limits: { maxAliasNamespaces: 2 } }))).toBe("AON_E_LIMIT_ARRAY_LENGTH");
    expect(decode(ns)).toBeTruthy();
  });
  it("disabling a limit with Infinity needs unsafeUnlimited; invalid limits are rejected", () => {
    expect(() => decode("a: 1", { limits: { maxArrayLength: Infinity } })).toThrow(/unsafeUnlimited/);
    expect(decode("a: 1", { limits: { maxArrayLength: Infinity, unsafeUnlimited: true } })).toEqual({ a: 1 });
    expect(() => decode("a: 1", { limits: { maxStringLength: NaN } })).toThrow(TypeError);
    expect(() => decode("a: 1", { limits: { maxStringLength: -1 } })).toThrow(TypeError);
  });
  it("T2 deep nesting is bounded (indentation and JSON)", () => {
    const deep = Array.from({ length: 70 }, (_, i) => `${"  ".repeat(i)}k:`).join("\n") + `\n${"  ".repeat(70)}v: 1`;
    expect(code(() => decode(deep))).toBe("AON_E_LIMIT_DEPTH");
    expect(code(() => decode(`a: @json ${"[".repeat(100)}${"]".repeat(100)}`))).toBe("AON_E_LIMIT_DEPTH");
    const cyc: Record<string, unknown> = {};
    cyc.self = cyc;
    expect(code(() => encode(cyc as never))).toBe("AON_E_CYCLE");
  });
  it("T2 maxDepth has a hard ceiling (1000) so deep input never overflows the call stack", () => {
    expect(() => decode("a: 1", { limits: { maxDepth: 1_000_000 } })).toThrow(TypeError);
    expect(() => encode({ a: 1 }, { maxDepth: 1_000_000 })).toThrow(TypeError);
    const N = 1000;
    let arr: unknown = 1;
    for (let i = 0; i < N - 1; i++) arr = [arr];
    let obj: unknown = { x: 1 };
    for (let i = 0; i < N - 1; i++) obj = { k: obj };
    for (const v of [arr, obj]) expect(decode(encode(v as never, { maxDepth: N }), { limits: { maxDepth: N } })).toEqual(v);
    expect(code(() => decode(`j: @json ${"[".repeat(5000)}${"]".repeat(5000)}`, { limits: { maxDepth: N } }))).toBe("AON_E_LIMIT_DEPTH");
  });
  it("T3 document and line size limits", () => {
    expect(code(() => decode("a: " + "x".repeat(200), { limits: { maxLineLength: 100 } }))).toBe("AON_E_LIMIT_LINE_LENGTH");
    expect(code(() => decode("a: 1\n".repeat(50), { limits: { maxDocumentLength: 100 } }))).toBe("AON_E_LIMIT_DOCUMENT_BYTES");
  });
  it("T4 integer overflow in codecs is rejected", () => {
    expect(code(() => decode("s: @table(3) v=seq(9007199254740991,1)"))).toBe("AON_E_CODEC_INVALID");
  });
  it("T5 prototype pollution: __proto__/constructor are inert data everywhere", () => {
    const docs = [
      '"__proto__":\n  polluted: yes',
      't: @table(1) "__proto__"\nyes',
      'j: @json {"__proto__":{"polluted":"yes"}}',
      "m: @table(2) @key,v\n__proto__,1\nconstructor,2",
    ];
    for (const d of docs) {
      const v = decode(d);
      expect(({} as Record<string, unknown>).polluted).toBeUndefined();
      expect(JSON.stringify(v)).toContain("__proto__".slice(0, 2));
    }
  });
  it("T5 a setter planted on Object.prototype is never triggered by decoding", () => {
    let hits = 0;
    Object.defineProperty(Object.prototype, "aonPlanted", {
      configurable: true,
      set() {
        hits++;
      },
      get() {
        return undefined;
      },
    });
    try {
      for (const d of [
        "aonPlanted: 1",
        "t: @table(2) aonPlanted,b\n1,x\n2,y",
        'j: @json {"aonPlanted":3}',
        "g: @table(1) a{aonPlanted}\n4",
      ]) {
        const v = decode(d) as Record<string, unknown>;
        expect(JSON.stringify(v)).toContain("aonPlanted");
      }
      expect(hits).toBe(0);
    } finally {
      delete (Object.prototype as Record<string, unknown>).aonPlanted;
    }
  });
  it("T6 duplicate keys are rejected (objects, JSON, keyed tables)", () => {
    expect(code(() => decode("a: 1\na: 2"))).toBe("AON_E_DUPLICATE_KEY");
    expect(code(() => decode('a: @json {"x":1,"x":2}'))).toBe("AON_E_DUPLICATE_KEY");
    expect(code(() => decode("m: @table(2) @key,v\nk,1\nk,2"))).toBe("AON_E_DUPLICATE_KEY");
  });
  it("T10 no code execution: payloads are data only", () => {
    expect(decode('x: "process.exit(1)"')).toEqual({ x: "process.exit(1)" });
    expect(code(() => decode("x: %js(alert(1))"))).toBe("AON_E_TYPE");
  });
  it("T17/T18 structure injection: values that look like syntax round-trip as strings", () => {
    const evil = ["@aon 0.1", "x: @table(9) a", "%f64(NaN)", "~", "- item", "a,b\nc: d", "# comment", '"', "[1,2]", '{"a":1}'];
    const data = { list: evil, rows: evil.map((v) => ({ v, w: v })) };
    expect(decode(encode(data))).toEqual(data);
  });
  it("T19 error messages truncate echoed input", () => {
    const r = validate("x: @" + "z".repeat(500));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.message.length).toBeLessThan(200);
  });
});

describe("context registry isolation (T11–T13)", () => {
  const data = { users: [{ id: "6f1e2d3c-0000-4000-8000-000000000001", name: "An" }] };
  const { payload, registry } = encodeContext(data, { scope: { tenant: "tenant-a" } });

  it("decode() refuses a context document", () => expect(code(() => decode(payload))).toBe("AON_E_REGISTRY_REQUIRED"));
  it("wrong tenant is rejected", () =>
    expect(code(() => decodeContext(payload, { registry, scope: { tenant: "tenant-b" } }))).toBe("AON_E_REGISTRY_MISMATCH"));
  it("another registry snapshot is rejected", () => {
    const other = createRegistry({ U: ["6f1e2d3c-0000-4000-8000-000000000009"] }, { tenant: "tenant-a" });
    expect(code(() => decodeContext(payload, { registry: other, scope: { tenant: "tenant-a" } }))).toBe("AON_E_REGISTRY_MISMATCH");
  });
  it("a tampered snapshot fails its integrity check", () => {
    const tampered = { ...registry, namespaces: { U: ["6f1e2d3c-0000-4000-8000-00000000dead"] } };
    expect(code(() => decodeContext(payload, { registry: tampered, scope: { tenant: "tenant-a" } }))).toBe("AON_E_REGISTRY_MISMATCH");
  });
  it("matching registry decodes", () => expect(decodeContext(payload, { registry, scope: { tenant: "tenant-a" } })).toEqual(data));
});

describe("encoder input validation", () => {
  it("rejects values outside the data model", () => {
    expect(code(() => encode({ a: undefined } as never))).toBe("AON_E_UNSUPPORTED_VALUE");
    expect(code(() => encode({ a: new Date(0) } as never))).toBe("AON_E_UNSUPPORTED_VALUE");
    expect(code(() => encode({ a: 1n } as never))).toBe("AON_E_UNSUPPORTED_VALUE");
    expect(code(() => encode({ a: new Map() } as never))).toBe("AON_E_UNSUPPORTED_VALUE");
    expect(code(() => encode([1, , 3] as never))).toBe("AON_E_UNSUPPORTED_VALUE");
  });
  it("very large tables do not overflow the call stack", () => {
    const rows = Array.from({ length: 300_000 }, (_, i) => ({ id: (i * 7) % 1000003, name: `n${i % 97}` }));
    const out = encode({ rows });
    expect(out.split("\n").length).toBe(300_001);
    expect((decode(out) as { rows: unknown[] }).rows.length).toBe(300_000);
  });
});
