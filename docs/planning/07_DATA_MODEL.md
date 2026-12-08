# 07 — Data Model (AON IR v0.1)

## 1. Types
| IR kind | JS input | JS output (default) | Text form | Notes |
|---|---|---|---|---|
| `null` | `null` | `null` | `null` | |
| `bool` | boolean | boolean | `true`/`false` | |
| `string` | string | string | bare, or quoted per doc 05 §3 (e.g. leading `@ % ~ #`, number-like, delimiter inside a cell) | must be valid Unicode scalar sequence; lone surrogates → error (option: `replace`) |
| `int` | safe-integer number | number | JSON number | `Number.isSafeInteger` |
| `float` | finite number | number | shortest round-trip repr (ECMAScript `Number::toString`, e.g. `1e+21`; negative zero written `-0`) | |
| `f64special` | `NaN`, `±Infinity` | same | `%f64(NaN)` `%f64(Inf)` `%f64(-Inf)`, or column `x:f64` with bare `NaN`, `Inf`, `-Inf` | JSON cannot carry these; AON preserves them. Negative zero needs no tag: untyped `-0` round-trips as −0 |
| `bigint` | `bigint` | `bigint` | `%big(123…)` or column `x:bigint` with bare digits | unsafe-integer `number` input → error unless `numbers:'lossy-allowed'` |
| `decimal` | `AONDecimal` (string-backed wrapper) | `AONDecimal` | `%dec(28.4400)` or column `x:decimal` | **preserves lexical scale** (`28.4400 ≠ 28.44` under exact equality) |
| `uuid` | string (detected) or `AONUuid` | string (canonical lowercase) or `AONUuid` | canonical string, alias, or `%u(...)` | detection is opt-in per column (§4) |
| `datetime` | `Date` or `AONDateTime` | `AONDateTime` (or `Date` if option) | RFC 3339 with offset, column `x:datetime` (unquoted) or `%dt(…)` | precision up to ns stored as string; `Date` input is ms + `Z` |
| `date` | `AONDate` | `AONDate` | `YYYY-MM-DD`, column `x:date` or `%date(…)` | |
| `duration` | `AONDuration` | `AONDuration` | ISO 8601 duration | P1 |
| `binary` | `Uint8Array` | `Uint8Array` | `%b(base64url)` | |
| `array` | Array | Array | `@table(N)` (uniform objects), `@list(N)` block or inline | holes → error (option `holes:'null'`) |
| `object` | plain object | plain object (own props via defineProperty) | `key: value` entries, 2-space indentation | string keys only |
| `map` | `Map` | `Map` | `%map` list form of `[k,v]` pairs | P1, keys of any scalar kind |
| `set` | `Set` | `Set` | `%set` array | P1; duplicate → error |
| `ref` | (internal) | resolved value | alias cell | shared-reference *identity* for objects is P3 (§5) |

`undefined`, functions, symbols, class instances other than the wrapper types, and Date objects with invalid time: **error `AON_E_UNSUPPORTED_VALUE`** by default. Option `unsupported: 'omit'` mirrors JSON.stringify for object properties only.

## 2. Edge-case behaviour (normative)
| Case | Behaviour |
|---|---|
| null vs missing field | Distinct. In tabular rows a missing field is the absent cell `~`. A literal string "~" is quoted |
| undefined | Error (default) / omit (option); never becomes null silently |
| empty string | `""` (always quoted) |
| empty object / array | `key: {}` / `key: @list(0)` |
| −0, NaN, ±Inf | −0 round-trips as untyped `-0`. NaN and ±Inf are preserved via f64special (`%f64(…)` or an `f64` column) |
| duplicate keys (decode) | `AON_E_DUPLICATE_KEY` (strict). No last-wins mode in v0.1 |
| `__proto__`, `constructor`, `prototype` keys | Allowed as data. Assigned via `Object.defineProperty`; never trigger setters (doc 14 T5) |
| Unicode | No normalization (NFC/NFD kept as-is). Keys compared by code-point sequence. Invalid UTF-8 in Buffer input → `AON_E_INVALID_UTF8` |
| key order | Preserved in object form. Tabular form requires identical key order across rows, or the encoder falls back to list form when `preserveKeyOrder: true` (default **true** in exact mode) |
| array order | Always preserved |
| numeric precision | JS numbers round-trip exactly via shortest repr. Unsafe integers need `bigint`/`decimal` |
| timestamp precision | Preserved lexically (fractional digits kept). Timezone offset kept; `Z` ≠ `+00:00` under exact equality, equal under semantic equality |
| type coercion | None. `"1"` stays a string; `1` stays a number. The decoder never guesses beyond the AON number grammar (doc 05 §3) and declared column types |

## 3. Equivalence levels
- **Exact (≡):** same kinds, same values, same lexical forms for decimal and datetime, same key order, `-0 ≢ 0`, `NaN ≡ NaN`. **AON Text guarantees `decode(encode(x)) ≡ x` for all supported x.**
- **Semantic (≈):** JSON value equality: numbers by mathematical value, key order ignored, `Z ≈ +00:00`, `28.4400 ≈ 28.44`. Used for cross-format differential tests against JSON.
- **Projection (≈ₚ):** `decode(encode(project(x,f))) ≡ project(x,f)`. It makes no claim about x itself.

Lexical number preservation (`28.4400`): **opt-in** through the `decimal` type (input must be `AONDecimal` or a string in a `decimal`-typed column). A plain JS number has no lexical form to preserve. [Decision recorded in ADR-004]

## 4. UUID detection
Never inferred globally. A column or field is UUID-typed only if (a) the schema or option declares it, or (b) `detectUuids: true` **and** 100% of the non-null values match the RFC 9562 canonical form. Mixed-case input: exact mode records the case by refusing `uuid` typing unless all values are lowercase (or `normalizeUuidCase: true`, which is an explicit lossy-to-lexical opt-in).

## 5. Shared and circular references
- **v0.1:** values form trees. *Identifier* aliasing (equal strings) is supported. *Object identity* (the same JS object referenced twice) is serialized twice.
- **Circular references:** rejected with `AON_E_CYCLE` (WeakSet check) in v0.1. Revisit in v0.3 only with evidence of demand. Cycles complicate bounded decoding and LLM readability.
