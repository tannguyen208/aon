// Conformance: the examples of docs/planning/05_FORMAT_SPECIFICATION.md §11 (E1–E42).
import { describe, expect, it } from "vitest";
import { AONError, createRegistry, decode, decodeContext, type AONErrorCode } from "../src/index.ts";

const valid: [string, string, unknown][] = [
  ["E1 object", "name: Tan\nrole: developer", { name: "Tan", role: "developer" }],
  [
    "E2 nested/empty/inline list",
    "project:\n  title: Bridge B-12\n  meta: {}\n  tags: @list(3) civil,bridge,2026",
    { project: { title: "Bridge B-12", meta: {}, tags: ["civil", "bridge", 2026] } },
  ],
  [
    "E3 table, unindented rows, unquoted timestamps",
    "users: @table(2) id,name,joinedAt\n1,Tan,2026-01-03T10:00:00Z\n2,Bao,2026-02-11T08:15:00Z",
    {
      users: [
        { id: 1, name: "Tan", joinedAt: "2026-01-03T10:00:00Z" },
        { id: 2, name: "Bao", joinedAt: "2026-02-11T08:15:00Z" },
      ],
    },
  ],
  [
    "E4 constant column keeps key order",
    "users: @table(3) name,active=true,role\nTan,developer\nBao,developer\nTrong,manager",
    {
      users: [
        { name: "Tan", active: true, role: "developer" },
        { name: "Bao", active: true, role: "developer" },
        { name: "Trong", active: true, role: "manager" },
      ],
    },
  ],
  [
    "E5 seq + constant",
    "stations: @table(4) distance=seq(0,20),type=pier,elevation\n112\n98\n130\n101",
    { stations: [0, 20, 40, 60].map((distance, i) => ({ distance, type: "pier", elevation: [112, 98, 130, 101][i] })) },
  ],
  [
    "E6 typed uuid + datetime",
    "events: @table(1) id:uuid,at:datetime\n0190a3e2-7b1c-7cc0-9f2e-1a2b3c4d5e6f,2026-12-08T09:30:00.120+07:00",
    { events: [{ id: "0190a3e2-7b1c-7cc0-9f2e-1a2b3c4d5e6f", at: "2026-12-08T09:30:00.120+07:00" }] },
  ],
  [
    "E7 decimal scale preserved",
    "prices: @table(2) sku,amount:decimal\nA1,28.4400\nA2,3.10",
    {
      prices: [
        { sku: "A1", amount: "28.4400" },
        { sku: "A2", amount: "3.10" },
      ],
    },
  ],
  [
    "E8 self-contained references",
    "customers: @table(2) @:C,id:uuid,name\nC1,6f1e2d3c-0000-4000-8000-000000000001,An\nC2,6f1e2d3c-0000-4000-8000-000000000002,Binh\norders: @table(3) id,customer:ref(C),total:decimal\n1,C2,10.50\n2,C1,7.00\n3,C2,1.25",
    {
      customers: [
        { id: "6f1e2d3c-0000-4000-8000-000000000001", name: "An" },
        { id: "6f1e2d3c-0000-4000-8000-000000000002", name: "Binh" },
      ],
      orders: [
        { id: 1, customer: "6f1e2d3c-0000-4000-8000-000000000002", total: "10.50" },
        { id: 2, customer: "6f1e2d3c-0000-4000-8000-000000000001", total: "7.00" },
        { id: 3, customer: "6f1e2d3c-0000-4000-8000-000000000002", total: "1.25" },
      ],
    },
  ],
  [
    "E10 legend",
    "@refs U(1) uuid\nU1,6f1e2d3c-0000-4000-8000-0000000000aa\ntasks: @table(2) title,owner:ref(U)\nFix bug,U1\nReview,U1",
    {
      tasks: [
        { title: "Fix bug", owner: "6f1e2d3c-0000-4000-8000-0000000000aa" },
        { title: "Review", owner: "6f1e2d3c-0000-4000-8000-0000000000aa" },
      ],
    },
  ],
  ["E11 absent vs null", "people: @table(2) name,phone\nAn,~\nBinh,null", { people: [{ name: "An" }, { name: "Binh", phone: null }] }],
  [
    "E13 inline literals",
    "balance: %dec(1000.00)\nbig: %big(123456789012345678901234567890)\nblob: %bin(AAEC_w)",
    { balance: "1000.00", big: "123456789012345678901234567890", blob: "AAEC_w" },
  ],
  [
    "E14 block list",
    "events: @list(3)\n  - seq: 0\n    kind: click\n  - plain string\n  - @table(2) a,b\n    1,2\n    3,4",
    {
      events: [
        { seq: 0, kind: "click" },
        "plain string",
        [
          { a: 1, b: 2 },
          { a: 3, b: 4 },
        ],
      ],
    },
  ],
  [
    "E15 rle",
    "@aon 0.1 codecs=rle\njobs: @table(5) id,status=rle(done*3,error*2)\n1\n2\n3\n4\n5",
    { jobs: [1, 2, 3, 4, 5].map((id) => ({ id, status: id <= 3 ? "done" : "error" })) },
  ],
  [
    "E16 sparse",
    "@aon 0.1 codecs=sparse\nvalues: @table(6) v=sparse(0;1:100,4:200)",
    { values: [0, 100, 0, 0, 200, 0].map((v) => ({ v })) },
  ],
  [
    "E17 delta",
    "@aon 0.1 codecs=delta\npts: @table(4) x:decimal=delta(-33373.334;-1,-2,3;0.001)",
    { pts: ["-33373.334", "-33373.335", "-33373.337", "-33373.334"].map((x) => ({ x })) },
  ],
  [
    "E18 dictionary",
    "@aon 0.1 codecs=dict\nstaff: @table(3) name,dept:dict(Engineering,QualityAssurance)\nTan,0\nBao,1\nTrong,0",
    {
      staff: [
        { name: "Tan", dept: "Engineering" },
        { name: "Bao", dept: "QualityAssurance" },
        { name: "Trong", dept: "Engineering" },
      ],
    },
  ],
  [
    "E19 quoted strings",
    'handle: "@tan"\npct: "%50"\ntilde: "~"\nempty: ""\nnum: "42"\nnote: ratio 3:2, ok',
    { handle: "@tan", pct: "%50", tilde: "~", empty: "", num: "42", note: "ratio 3:2, ok" },
  ],
  [
    "E21 root table, tab delimiter",
    "@aon 0.1 delim=tab\n@table(2) a,b\nx\t1\ny\t2",
    [
      { a: "x", b: 1 },
      { a: "y", b: 2 },
    ],
  ],
  [
    "E40 @json escape hatch",
    'title: Release notes\nrepos: @json [{"id":1,"owner":{"login":"a"},"topics":["ai"]},{"id":2,"license":null}]',
    {
      title: "Release notes",
      repos: [
        { id: 1, owner: { login: "a" }, topics: ["ai"] },
        { id: 2, license: null },
      ],
    },
  ],
  ["E41 quoted list item", 'notes: @list(2)\n  - "x: y"\n  - plain', { notes: ["x: y", "plain"] }],
];

const invalid: [string, string, AONErrorCode][] = [
  ["E22 too few rows", "u: @table(3) a\n1\n2", "AON_E_COUNT_MISMATCH"],
  ["E23 expansion bomb", "items: @table(1000000000000) active=true", "AON_E_LIMIT_ARRAY_LENGTH"],
  ["E24 rle sum ≠ N", "@aon 0.1 codecs=rle\nj: @table(5) s=rle(a*2,b*2)", "AON_E_CODEC_INVALID"],
  ["E25 undeclared non-core codec", "j: @table(2) s=rle(a*2)", "AON_E_UNKNOWN_CODEC"],
  ["E26 undefined namespace", "t: @table(1) owner:ref(U)\nU1", "AON_E_ALIAS_UNDEFINED"],
  [
    "E27 alias out of range",
    "c: @table(1) @:C,id:uuid,name\nC1,6f1e2d3c-0000-4000-8000-000000000001,An\no: @table(1) c:ref(C)\nC2",
    "AON_E_ALIAS_UNDEFINED",
  ],
  [
    "E28 label out of sequence",
    "c: @table(2) @:C,id:uuid,name\nC1,6f1e2d3c-0000-4000-8000-000000000001,An\nC3,6f1e2d3c-0000-4000-8000-000000000002,Binh",
    "AON_E_CODEC_INVALID",
  ],
  [
    "E29 context without registry",
    "@aon 0.1 profile=context registry=r-1 rhash=9f2c4a1be03d7781\nc: @table(1) id@:C,name\nC1,An",
    "AON_E_REGISTRY_REQUIRED",
  ],
  ["E31 unsupported major version", "@aon 2.0\na: 1", "AON_E_UNSUPPORTED_VERSION"],
  ["E32 wrong cell count", "u: @table(1) a,b\n1", "AON_E_SYNTAX_CELL_COUNT"],
  ["E33 type violation", "e: @table(1) id:uuid\nnot-a-uuid", "AON_E_TYPE"],
  ["E34 duplicate key", "a: 1\na: 2", "AON_E_DUPLICATE_KEY"],
  ["E35 seq overflows", "s: @table(3) v:int=seq(9007199254740990,1)", "AON_E_CODEC_INVALID"],
  ["E36 bad inline literal", "x: %f64(nan)", "AON_E_TYPE"],
  ["E37 unknown header param", "@aon 0.1 profil=text\na: 1", "AON_E_SYNTAX_HEADER"],
  ["E38 tab in indentation", "a:\n\tb: 1", "AON_E_SYNTAX_INDENT"],
  ["E39 unknown keyword", "x: @matrix(2) a", "AON_E_UNKNOWN_DIRECTIVE"],
  ["E42 invalid JSON after @json", 'a: @json {"x":1,}', "AON_E_SYNTAX_VALUE"],
  ["CR line endings", "a: 1\r\nb: 2", "AON_E_SYNTAX_LINE_END"],
  ["E44 reference inside a column group", "t: @table(1) g{owner:ref(U)}\nU1", "AON_E_SYNTAX_HEADER"],
  ["E45 nested group cell count", "t: @table(1) g{a,b{c,d}}\n1,2", "AON_E_SYNTAX_CELL_COUNT"],
  ["E48 value codec inside a sub-table", "t: @table(1) x[]{a=1}\n[]", "AON_E_SYNTAX_HEADER"],
  ["E49 sub-table row cell count", "t: @table(1) x[]{a,b}\n[1,2|3]", "AON_E_SYNTAX_CELL_COUNT"],
  ["E50 sub-table cell that is not a list", "t: @table(1) x[]{a}\nhello", "AON_E_TYPE"],
  ["trailing space", "a: 1 ", "AON_E_SYNTAX_TRAILING_SPACE"],
];

const codeOf = (fn: () => unknown): string => {
  try {
    fn();
  } catch (e) {
    if (e instanceof AONError) return e.code;
    throw e;
  }
  return "no error";
};

describe("spec examples — valid", () => {
  for (const [name, text, expected] of valid) it(name, () => expect(decode(text)).toEqual(expected));

  it("E43 nested column groups with a constant leaf (ADR-014)", () => {
    expect(decode("orders: @table(2) id,shipping{method,address{city,country=VN}}\n1,express,Hanoi\n2,standard,Hue")).toEqual({
      orders: [
        { id: 1, shipping: { method: "express", address: { city: "Hanoi", country: "VN" } } },
        { id: 2, shipping: { method: "standard", address: { city: "Hue", country: "VN" } } },
      ],
    });
  });

  it("E46 sub-table cells, including an empty array (ADR-015)", () => {
    expect(decode("orders: @table(2) id,items[]{sku,qty,price:decimal}\n1,[A1,2,10.50|B2,1,3.00]\n2,[]")).toEqual({
      orders: [
        {
          id: 1,
          items: [
            { sku: "A1", qty: 2, price: "10.50" },
            { sku: "B2", qty: 1, price: "3.00" },
          ],
        },
        { id: 2, items: [] },
      ],
    });
  });

  it("E47 nested sub-tables with absent and null cells", () => {
    expect(decode('teams: @table(2) name,members[]{name,skills,certs[]{name}}\nDesign,[An,["CAD"],[PE]|Binh,[],~]\nSurvey,null')).toEqual({
      teams: [
        {
          name: "Design",
          members: [
            { name: "An", skills: ["CAD"], certs: [{ name: "PE" }] },
            { name: "Binh", skills: [] },
          ],
        },
        { name: "Survey", members: null },
      ],
    });
  });

  it("E51 a sub-table inside a column group (ADR-016)", () => {
    expect(decode("apps: @table(2) name,spec{replicas,containers[]{image,port}}\napi,2,[api:1.0,8080|sidecar:2,9090]\nweb,1,[]")).toEqual({
      apps: [
        {
          name: "api",
          spec: {
            replicas: 2,
            containers: [
              { image: "api:1.0", port: 8080 },
              { image: "sidecar:2", port: 9090 },
            ],
          },
        },
        { name: "web", spec: { replicas: 1, containers: [] } },
      ],
    });
  });

  it("E12 IEEE specials keep -0 and NaN", () => {
    const v = decode("readings: @table(4) v:f64\n-0\nNaN\nInf\n1.5") as { readings: { v: number }[] };
    expect(Object.is(v.readings[0]!.v, -0)).toBe(true);
    expect(Number.isNaN(v.readings[1]!.v)).toBe(true);
    expect(v.readings[2]!.v).toBe(Infinity);
    expect(v.readings[3]!.v).toBe(1.5);
  });

  it("E20 __proto__ key is plain data and does not pollute prototypes", () => {
    const v = decode('"__proto__": x') as Record<string, unknown>;
    expect(Object.prototype.hasOwnProperty.call(v, "__proto__")).toBe(true);
    expect(({} as Record<string, unknown>).x).toBeUndefined();
    expect(Object.getPrototypeOf(v)).toBe(Object.prototype);
  });

  it("E9 context profile decodes with the matching registry", () => {
    const registry = createRegistry(
      { C: ["6f1e2d3c-0000-4000-8000-000000000001", "6f1e2d3c-0000-4000-8000-000000000002"] },
      { tenant: "t1" },
      "req-01J7",
    );
    const text = `@aon 0.1 profile=context registry=req-01J7 rhash=${registry.hash}\ncustomers: @table(2) id@:C,name\nC1,An\nC2,Binh`;
    expect(decodeContext(text, { registry, scope: { tenant: "t1" } })).toEqual({
      customers: [
        { id: "6f1e2d3c-0000-4000-8000-000000000001", name: "An" },
        { id: "6f1e2d3c-0000-4000-8000-000000000002", name: "Binh" },
      ],
    });
  });
});

describe("spec examples — invalid", () => {
  for (const [name, text, code] of invalid) it(`${name} → ${code}`, () => expect(codeOf(() => decode(text))).toBe(code));

  it("E30 registry hash mismatch → AON_E_REGISTRY_MISMATCH", () => {
    const registry = createRegistry({ C: ["6f1e2d3c-0000-4000-8000-000000000001"] }, { tenant: "t1" }, "req-1");
    const text = "@aon 0.1 profile=context registry=req-1 rhash=0000000000000000\nc: @table(1) id@:C,name\nC1,An";
    expect(codeOf(() => decodeContext(text, { registry, scope: { tenant: "t1" } }))).toBe("AON_E_REGISTRY_MISMATCH");
  });
});
