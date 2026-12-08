# @aon-format/aon

**AON — Adaptive Object Notation.** Token-efficient, lossless, reference-aware text serialization for LLM inputs.

> **Status: alpha (format 0.1).** The format may still change. Token savings are measured. Model *comprehension accuracy* is **not yet measured**: use AON for model input and evaluate it on your own tasks. Use JSON for model *output*.

```sh
npm install @aon-format/aon
```

```ts
import { encode, decode } from "@aon-format/aon";

const data = {
  stations: [
    { distance: 0, type: "pier", elevation: 112 },
    { distance: 20, type: "pier", elevation: 98 },
    { distance: 40, type: "pier", elevation: 130 },
  ],
};

const text = encode(data);
// stations: @table(3) distance=seq(0,20),type=pier,elevation
// 112
// 98
// 130

decode(text); // deep-equal to `data`, key order included
```

## What AON does
- **Tables with a declared row count:** `key: @table(N) col,col` header, unindented rows, `,` cells.
- **Column codecs, applied only after exact verification of every value:**
  - constant `col=v`;
  - sequences `seq(a,d[,k])`, including datetime sequences;
  - `cycle(…)`;
  - templates `fmt("user{}@x.com",seq(1,1))`;
  - shared prefixes `prefix="…"`.
- **Typed columns:** `:uuid` and `:decimal` (decimal scale preserved exactly). IEEE specials `-0`, `NaN` and `±Infinity` round-trip.
- **Nested data:** column groups, nested to any depth (`shipping{method,address{city,country=VN}}`), sub-tables for arrays of objects (`items[]{sku,qty}` → `[S1,2|S2,1]`), JSON cells for non-uniform values, keyed tables (`@key`) for maps, and an `@json` escape hatch, so output never exceeds compact JSON by more than ~1%.
- **Reversible references:** repeated foreign-key UUIDs become aliases (`C17`) that decode back to the exact ids. The **context profile** moves ids into a hash-pinned, tenant-scoped registry.
- **Strict, bounded decoding:** stable error codes, resource limits checked before allocation, duplicate-key rejection, prototype-pollution-safe objects, no `eval`.
- **Zero runtime dependencies.** ESM, with types bundled. Node ≥ 20, browsers, Deno, Bun.

## API
| Function | Purpose |
|---|---|
| `encode(value, options?)` | AON Text (self-contained). `options.target: "llm"` (default) or `"machine"` (adds delta, base58 UUIDs and other high-compression codecs that are harder for models to read). |
| `decode(text, options?)` | Strict decode. `options.limits` overrides `DEFAULT_LIMITS`. |
| `validate(text)` | `{ ok: true }` or `{ ok: false, error }` without throwing. |
| `encodeContext(value, { scope })` | `{ payload, registry }`. Ids live in the registry. |
| `decodeContext(text, { registry, scope })` | Requires the matching registry and tenant. |
| `createRegistry`, `verifyRegistry` | Build and check registry snapshots. |

Errors are thrown as `AONError` with a stable `code` (e.g. `AON_E_COUNT_MISMATCH`, `AON_E_LIMIT_ARRAY_LENGTH`).

**Supported data model:** JSON values plus `-0`, `NaN` and `±Infinity`. `undefined`, `Date`, `Map`, `BigInt`, class instances and cycles are rejected with `AON_E_UNSUPPORTED_VALUE` / `AON_E_CYCLE`; convert them to plain data first.

## Security notes
- Aliases and registries are **not** authorization. Authorize access to the referenced entities yourself.
- Serialization is **not** a prompt-injection defense. Treat model output as untrusted.

## Token measurements
These come from synthetic data: 24 datasets, n = 1000, 6 tokenizers from 5 families, all OpenAI/open-weight tokenizers. Claude and Gemini tokenizers have not been measured.
- Geometric mean: **0.64–0.68×** the tokens of the better of compact JSON and CSV, and about **0.47×** compact JSON.
- Methodology and raw results are in the repository (`research/experiments/E002-token-study`).

## License
MIT
