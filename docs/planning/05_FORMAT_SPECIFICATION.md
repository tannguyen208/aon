# 05 — AON Text Format Specification (Draft 0.1)

Status: **Draft. Becomes normative in Phase 6.** Keywords MUST/SHOULD/MAY per RFC 2119/8174.
AON Text is a standalone format. This document and `06_GRAMMAR.ebnf` define it completely, with no external base specification.

## 1. Design decisions (evidence: E001, `research/experiments/E001-token-feasibility/`)
| Question | Decision | Reason |
|---|---|---|
| How are blocks delimited? | **Indentation for objects and list items. Declared counts `@table(N)` / `@list(N)` for tables and lists** | Counts let the decoder end a block with no lookahead heuristics, detect truncation, and validate size before allocating |
| Should table rows be indented? | **No. Rows sit at the same indentation as their header** | Measured: 2-space row indentation costs exactly 1 token per row (o200k and cl100k) [M]. The count already marks where the rows end |
| Cell delimiter | **`,` by default, `tab` optional** (`delim=tab`) | Measured: `,` and tab cost the same; `\|` costs 1 extra token per row after hex/UUID cells; `, ` and ` \| ` cost 1 extra token per row [M] |
| How are types and codecs declared? | **Per column in the table header: `name:type`, `name=codec`** | Declared once per column instead of once per cell, next to the data it describes |
| How are structural keywords marked? | **The `@` sigil (`@table`, `@list`, `@refs`, `@aon`, `@:P`)** | Cannot collide with data, because encoders quote any string that starts with `@` |
| Inline typed values | **`%tag(payload)`** | Rare. Most typed values use column types |
| Byte-length prefixes | **Not used** | Unreadable for LLMs and fragile when text is re-indented |

## 2. Lexical rules
- **Encoding:** UTF-8, no BOM. Invalid UTF-8 → `AON_E_INVALID_UTF8`. Line terminator LF. CR is rejected (`AON_E_SYNTAX_LINE_END`).
- **Indentation:** leading spaces in multiples of 2. Tabs in indentation → `AON_E_SYNTAX_INDENT`. Depth = spaces / 2.
- **Comment lines:** a line whose first non-space character is `#` is ignored entirely. Comments are full-line only. Encoders MUST NOT emit comments. Blank lines are ignored outside table rows and inline lists.
- **Trailing spaces:** not allowed (`AON_E_SYNTAX_TRAILING_SPACE`).

## 3. Scalars
| Form | Meaning |
|---|---|
| `null` `true` `false` | null, booleans |
| number | JSON number grammar `-?(0\|[1-9][0-9]*)(\.[0-9]+)?([eE][+-]?[0-9]+)?`. Decodes to an IEEE-754 double. `-0` decodes to negative zero |
| `"…"` | quoted string with JSON escapes (`\" \\ \/ \b \f \n \r \t \uXXXX`). Lone surrogates → error |
| `%tag(payload)` | typed literal (§6) |
| `~` | absent (table cells only, §5.3) |
| `P<k>` (e.g. `C17`) | alias, only in `ref(P)` columns and `@:P` label columns |
| anything else | bare string |

**A string MUST be quoted when any of these holds:** it is empty; it has leading or trailing whitespace; it equals `null`, `true` or `false`; it matches `^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$`; it starts with `"`, `@`, `%`, `~`, `#`, `[` or `{`; it equals `-` or starts with `- `; it contains a control character (U+0000–U+001F, U+007F); it appears in a table cell or inline list and contains the active delimiter; it is a block-list item and starts like an object entry (`key:` followed by a space or end of line).
Object values run to the end of the line, so `:` and `,` inside them are fine unquoted. A timestamp such as `2026-12-08T09:30:00Z` never needs quotes.

**Keys** are bare if they match `^[A-Za-z_][A-Za-z0-9_.-]*$`. Otherwise they are quoted with JSON escapes.

## 4. Document structure
```
document  = [header] {refs-block} root
header    = "@aon" SP version {SP param}          ; optional when no non-core codec and profile=text
root      = object-body | root-table | root-list | "@value" SP scalar
```
Header params, in this order in canonical mode:
- `profile=text|context` (default `text`)
- `codecs=` a comma list of the **non-core** codecs and features used (`dict`, `rle`, `sparse`, `delta`, `uuid58`, `hex64`, `rows`). The decoder MUST reject codecs it doesn't know, and MUST reject documents that use a non-core feature without declaring it.
- `registry=<id>` and `rhash=<16 hex>` (context profile only)
- `delim=comma|tab` (default `comma`)

`const`, `seq` and `ref` are core codecs and need no declaration.

## 5. Values
### 5.1 Objects
```
key: scalar                    ; field
key:                           ; nested non-empty object, entries at depth+1
key: {}                        ; empty object
key: @table(N) spec,spec,…     ; table (§5.3)
key: @list(N)                  ; block list, N items at depth+1 (§5.2)
key: @list(N) v,v,…            ; inline list of N primitives on one line
key: @json <compact JSON>      ; escape hatch for irregular subtrees (ADR-012); also valid as the root line
```
`@json` content is RFC 8259 JSON on one line. It is decoded by a strict JSON parser under the same limits (depth, sizes, duplicate keys → error). It carries only the JSON value model: no AON types, codecs or references. Encoders choose it per subtree when it is cheaper (E002: nested and irregular data otherwise cost +17% to +44% more than compact JSON).
Duplicate keys at one depth → `AON_E_DUPLICATE_KEY`.

### 5.2 Block lists
Each item starts with `- ` at depth+1:
```
- scalar
- key: value          ; object item. Its further entries sit at depth+2
- @table(N) specs     ; table item. Its rows sit at depth+2
- @list(N) …          ; nested list
- {}                  ; empty object
```
Exactly N items. `@list(0)` is the empty list.

### 5.3 Tables
`key: @table(N) spec,…` is followed by **exactly N row lines at the same depth as the header line**. Each row holds one cell per *cell-bearing* spec, separated by the active delimiter. Every cell is a primitive (no nesting; nested data uses `@list`).
```
spec        = [key] "@:" P | key [":" type] ["=" codec]
```
- `@:P` (no key) is a *synthetic* label column. It is not part of the decoded object (text profile; the id stays in its own typed column).
- `key@:P` is a label column that *is* field `key`: its value is `P<k>` resolved through the registry, so position and key order survive (context profile).
- A spec **without** `=` takes one cell per row.
- A spec **with** `=` takes **no** cells. The codec supplies its values.
- `@:P` MAY appear only as the first spec. Each row's first cell is then `P<k>`, where k is the 1-based row number (`AON_E_CODEC_INVALID` otherwise). This defines alias namespace P.
- Decoded object key order is the spec order, including `=` specs.
- Cell `~` means the key is **absent** from that row's object. The string "~" is always quoted.
- A table whose specs all carry `=` has no row lines.

**Types:** `int float f64 bigint decimal uuid datetime date duration binary string bool ref(P) dict(v,…)`.
A typed cell holds the bare lexical form. Examples:
- a decimal cell `28.4400` keeps scale 4;
- an `f64` cell may also be `NaN`, `Inf`, `-Inf`;
- a `dict` cell is a 0-based index;
- a `ref(P)` cell is an alias.

Untyped cells follow §3.

**Codecs:**
| Form | Values for row i (0-based) | Rule checked before allocating |
|---|---|---|
| `=<scalar>` | the same scalar for every row | the scalar parses under the column type |
| `=seq(a,d)` | a + i·d | a and d are integers, or decimals with equal scale; no overflow |
| `=rle(v*c,…)` | the runs, in order | the counts sum to exactly N |
| `=sparse(dflt;i:v,…)` | dflt, except at the listed indices | indices strictly increasing, all < N |
| `=delta(first;d1,…;q)` | v0 = first, vi = v(i−1) + di·q | exactly N−1 deltas; exact decimal arithmetic |
| `=seq(a,d,k)` | a + ⌊i/k⌋·d (each value repeated k times) | integers; k ≥ 1 |
| `:datetime=seq(t0,step[,k])` | t0 + ⌊i/k⌋·step, rendered in t0's lexical form (`…Z` or `….mmmZ`) | step `Ns` or `Nms`; every value re-renders exactly |
| `=cycle(v1,…,vp)` | v[i mod p] | 2 ≤ p ≤ 64, N ≥ 2p |
| `=fmt("tpl",seq(a,d[,k]))` | tpl with `{}` (or `{:0W}`, zero-padded to width W) replaced by the seq value | every value re-renders exactly |

**Cell-bearing column modifiers and forms:**
- `key prefix="P"`: each cell holds the remainder; value = P + cell. Every value must start with P.
- `key{a,b,…}` (**column group**): the value is an object `{a,b,…}` in that key order. Each field is a leaf spec (with optional type, codec or `prefix=`) or a nested group, e.g. `shipping{method,address{city,country=VN}}` (ADR-014). Cells are consumed depth-first; codec leaves take no cell. Labels, `ref(P)` and `@key` are not allowed inside a group. A group in a top-level table column may also hold a sub-table field `key[]{…}`, which takes one cell (ADR-016).
- `key[]{f1,f2,…}` (**sub-table**, ADR-015): the value is an array of objects. The cell is `[row|row|…]`, each row `cell,cell,…` in field order; `[]` = empty array, `null`, or `~` (absent). Fields are typed leaves, plain groups, nested sub-tables or JSON values; no value codecs, `prefix=`, labels, references or `@key` inside. In sub-cells, strings containing `, | [ ] { } "` are quoted.
- **JSON cell:** a cell starting with `[` or `{` is a bracket-balanced JSON value (non-uniform nested values inside tables). Strings starting with `[` or `{` are always quoted, so there is no ambiguity.
- `@key` as the first spec makes it a **keyed table**: the table decodes to an *object* whose keys are the `@key` cells and whose values are the row objects (for maps whose values are uniform objects).

**aon-max profile only (machine profile, ADR-013).** These are *not* allowed when `target:'llm'` unless decode tools are exposed:
- `:uuid58`: canonical lowercase UUID written in base58.
- `:hex64`: lowercase even-length hex written in base64url.
- `@:P=rows`: implicit alias labels, where row k is P<k> with no label cell.
- `delta` (above).

### 5.4 Reference legends
`@refs P(N) type` is followed by N rows `P<k>,value` at depth 0. It defines namespace P for ids whose owning rows are not in the document. Each namespace is defined once per document (`AON_E_ALIAS_REDEFINED`), either by an `@:P` column or by an `@refs` block.

### 5.5 Context profile
With `profile=context`, each owned id column is written as `key@:P`: the cells are labels and the uuid values live in the external registry named by `registry` and pinned by `rhash` (doc 10). Decoding without the matching registry → `AON_E_REGISTRY_REQUIRED` / `AON_E_REGISTRY_MISMATCH`.

## 6. Typed literals
The tags are `%uuid(…)`, `%dec(…)`, `%big(…)`, `%f64(NaN|Inf|-Inf)`, `%dt(…)`, `%date(…)`, `%dur(…)` and `%bin(base64url)`. The payload follows that type's lexical grammar (06). It contains no `)` and no escapes.

## 7. Processing model
1. **Lex:** check UTF-8, line endings, indentation and comments, and enforce `maxDocumentBytes` and `maxLineLength`.
2. **Header:** check the version and the `codecs` list.
3. **Syntax parse** with an explicit stack (no recursion), producing an AST. Errors here are `AON_E_SYNTAX_*`.
4. **Semantic validation, before any allocation:**
   - every declared count ≤ `maxArrayLength`;
   - the sum of all counts plus codec expansions ≤ `maxTotalValues`;
   - the total characters of string values not written out in the document (codec values, `prefix=`, dictionary entries, alias and registry references) ≤ `maxExpandedLength` (default 64 Mi), else `AON_E_LIMIT_TOTAL_VALUES`;
   - row and cell counts match;
   - codec rules hold;
   - every alias namespace is defined and every alias resolves;
   - in context mode, the registry matches;
   - every typed value parses.
5. **Materialize** lazily (ColumnSource), counting decoded bytes against `maxDecodedBytes`.

A document that passes the grammar MUST still be rejected when step 4 fails.

## 8. Canonical form (deterministic mode)
- Header present only when required.
- Params in §4 order.
- 2-space indentation; `,` delimiter.
- Specs in first-seen key order.
- Numbers in ECMAScript `Number::toString` form, except negative zero, which is written `-0`.
- Lowercase UUIDs; no comments; LF line endings; no trailing newline.
- Codec choice depends only on (input, options, format version). Budgets are work units, never wall-clock time (doc 09).

## 9. Errors
`AON_E_SYNTAX_INDENT`, `AON_E_SYNTAX_LINE_END`, `AON_E_SYNTAX_TRAILING_SPACE`, `AON_E_SYNTAX_HEADER`, `AON_E_SYNTAX_VALUE`, `AON_E_SYNTAX_CELL_COUNT`, `AON_E_COUNT_MISMATCH`, `AON_E_UNKNOWN_DIRECTIVE`, `AON_E_UNKNOWN_CODEC`, `AON_E_UNSUPPORTED_VERSION`, `AON_E_TYPE`, `AON_E_LIMIT_<NAME>`, `AON_E_ALIAS_UNDEFINED`, `AON_E_ALIAS_REDEFINED`, `AON_E_REGISTRY_REQUIRED`, `AON_E_REGISTRY_MISMATCH`, `AON_E_DUPLICATE_KEY`, `AON_E_INVALID_UTF8`, `AON_E_CYCLE`, `AON_E_UNSUPPORTED_VALUE`, `AON_E_CODEC_INVALID`.
Each error carries `{code, message, line, column, path}`. The codes are stable; the messages are not part of the contract.

## 10. Versioning
`@aon MAJOR.MINOR`. A decoder accepts any MINOR of its own MAJOR that is ≤ its own, and also a newer MINOR whose `codecs=` list it fully supports. A new MAJOR is rejected. Adding a codec or type is a MINOR bump plus an ADR. Changing meaning is a MAJOR bump. `@x-…` directives and `x-…` codecs are experimental and are rejected unless explicitly allowed.

## 11. Examples (✔ valid, ✘ invalid → expected error)
**E1 ✔ object**
```
name: Tan
role: developer
```
**E2 ✔ nested object, empty object, inline list**
```
project:
  title: Bridge B-12
  meta: {}
  tags: @list(3) civil,bridge,2026
```
**E3 ✔ table: rows unindented, timestamps unquoted**
```
users: @table(2) id,name,joinedAt
1,Tan,2026-01-03T10:00:00Z
2,Bao,2026-02-11T08:15:00Z
```
**E4 ✔ constant column; key order kept (`active` decoded between name and role)**
```
users: @table(3) name,active=true,role
Tan,developer
Bao,developer
Trong,manager
```
**E5 ✔ sequence + constant**
```
stations: @table(4) distance=seq(0,20),type=pier,elevation
112
98
130
101
```
**E6 ✔ typed uuid + datetime**
```
events: @table(1) id:uuid,at:datetime
0190a3e2-7b1c-7cc0-9f2e-1a2b3c4d5e6f,2026-12-08T09:30:00.120+07:00
```
**E7 ✔ decimal scale preserved**
```
prices: @table(2) sku,amount:decimal
A1,28.4400
A2,3.10
```
**E8 ✔ self-contained references with explicit labels**
```
customers: @table(2) @:C,id:uuid,name
C1,6f1e2d3c-0000-4000-8000-000000000001,An
C2,6f1e2d3c-0000-4000-8000-000000000002,Binh
orders: @table(3) id,customer:ref(C),total:decimal
1,C2,10.50
2,C1,7.00
3,C2,1.25
```
**E9 ✔ context profile (uuids in the registry)**
```
@aon 0.1 profile=context registry=req-01J7 rhash=9f2c4a1be03d7781
customers: @table(2) id@:C,name
C1,An
C2,Binh
```
→ `[{id:<registry C1>,name:"An"},{id:<registry C2>,name:"Binh"}]`, with `id` decoded first, as it was in the input.
**E10 ✔ legend for ids not owned by any table**
```
@refs U(1) uuid
U1,6f1e2d3c-0000-4000-8000-0000000000aa
tasks: @table(2) title,owner:ref(U)
Fix bug,U1
Review,U1
```
**E11 ✔ absent vs null**
```
people: @table(2) name,phone
An,~
Binh,null
```
→ `[{name:"An"},{name:"Binh",phone:null}]`

**E12 ✔ IEEE specials**
```
readings: @table(4) v:f64
-0
NaN
Inf
1.5
```
**E13 ✔ inline literals**
```
balance: %dec(1000.00)
big: %big(123456789012345678901234567890)
blob: %bin(AAEC_w)
```
**E14 ✔ block list of mixed items**
```
events: @list(3)
  - seq: 0
    kind: click
  - plain string
  - @table(2) a,b
    1,2
    3,4
```
**E15 ✔ RLE**
```
@aon 0.1 codecs=rle
jobs: @table(5) id,status=rle(done*3,error*2)
1
2
3
4
5
```
**E16 ✔ sparse (no row lines)**
```
@aon 0.1 codecs=sparse
values: @table(6) v=sparse(0;1:100,4:200)
```
**E17 ✔ delta**
```
@aon 0.1 codecs=delta
pts: @table(4) x:decimal=delta(-33373.334;-1,-2,3;0.001)
```
→ −33373.334, −33373.335, −33373.337, −33373.334

**E18 ✔ dictionary**
```
@aon 0.1 codecs=dict
staff: @table(3) name,dept:dict(Engineering,QualityAssurance)
Tan,0
Bao,1
Trong,0
```
**E19 ✔ strings that need quotes**
```
handle: "@tan"
pct: "%50"
tilde: "~"
empty: ""
num: "42"
note: ratio 3:2, ok
```
**E20 ✔ prototype-named key is plain data**
```
"__proto__": x
```
**E21 ✔ root table and tab delimiter**
```
@aon 0.1 delim=tab
@table(2) a,b
x	1
y	2
```
**E22 ✘ too few rows** → `AON_E_COUNT_MISMATCH`
```
u: @table(3) a
1
2
```
**E23 ✘ expansion bomb** → `AON_E_LIMIT_ARRAY_LENGTH` (checked before allocation)
```
items: @table(1000000000000) active=true
```
**E24 ✘ RLE sum ≠ N** → `AON_E_CODEC_INVALID`
```
@aon 0.1 codecs=rle
j: @table(5) s=rle(a*2,b*2)
```
**E25 ✘ non-core codec not declared** → `AON_E_UNKNOWN_CODEC`
```
j: @table(2) s=rle(a*2)
```
**E26 ✘ undefined alias namespace** → `AON_E_ALIAS_UNDEFINED`
```
t: @table(1) owner:ref(U)
U1
```
**E27 ✘ alias out of range** → `AON_E_ALIAS_UNDEFINED`
```
c: @table(1) @:C,name
C1,An
o: @table(1) c:ref(C)
C2
```
**E28 ✘ label out of sequence** → `AON_E_CODEC_INVALID`
```
c: @table(2) @:C,name
C1,An
C3,Binh
```
**E29 ✘ context document decoded without a registry** → `AON_E_REGISTRY_REQUIRED`. The typed API also rejects this at compile time (doc 11).
**E30 ✘ registry hash mismatch** (wrong tenant or session snapshot) → `AON_E_REGISTRY_MISMATCH`
**E31 ✘ unsupported major version** → `AON_E_UNSUPPORTED_VERSION`
```
@aon 2.0
a: 1
```
**E32 ✘ wrong cell count** → `AON_E_SYNTAX_CELL_COUNT`
```
u: @table(1) a,b
1
```
**E33 ✘ type violation** → `AON_E_TYPE`
```
e: @table(1) id:uuid
not-a-uuid
```
**E34 ✘ duplicate key** → `AON_E_DUPLICATE_KEY`
```
a: 1
a: 2
```
**E35 ✘ seq overflows int** → `AON_E_CODEC_INVALID`
```
s: @table(3) v:int=seq(9007199254740990,1)
```
**E36 ✘ bad inline literal** → `AON_E_TYPE`
```
x: %f64(nan)
```
**E37 ✘ unknown header param** → `AON_E_SYNTAX_HEADER`
```
@aon 0.1 profil=text
a: 1
```
**E38 ✘ tab in indentation** → `AON_E_SYNTAX_INDENT`
**E39 ✘ unknown structural keyword** → `AON_E_UNKNOWN_DIRECTIVE`
```
x: @matrix(2) a
```
**E40 ✔ `@json` escape hatch for an irregular subtree**
```
title: Release notes
repos: @json [{"id":1,"owner":{"login":"a"},"topics":["ai"]},{"id":2,"license":null}]
```
**E41 ✔ list item string that looks like an entry must be quoted**
```
notes: @list(2)
  - "x: y"
  - plain
```
**E42 ✘ invalid JSON after `@json`** → `AON_E_SYNTAX_VALUE`
```
a: @json {"x":1,}
```
