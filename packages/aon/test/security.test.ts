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
  it("T2 deep nesting is bounded (indentation and JSON)", () => {
    const deep = Array.from({ length: 70 }, (_, i) => `${"  ".repeat(i)}k:`).join("\n") + `\n${"  ".repeat(70)}v: 1`;
    expect(code(() => decode(deep))).toBe("AON_E_LIMIT_DEPTH");
    expect(code(() => decode(`a: @json ${"[".repeat(100)}${"]".repeat(100)}`))).toBe("AON_E_LIMIT_DEPTH");
    const cyc: Record<string, unknown> = {};
    cyc.self = cyc;
    expect(code(() => encode(cyc as never))).toBe("AON_E_CYCLE");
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
