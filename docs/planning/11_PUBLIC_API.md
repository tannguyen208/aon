# 11 — Public API

Package name placeholder: `aon` (final scope TBD, ADR-010). ESM-only, TypeScript types included (ADR-009).

## 1. Simple API (mirrors JSON)
```ts
import { encode, decode } from 'aon';
const text = encode(data);          // AON Text, ai-safe, FAST, self-contained
const back = decode(text);          // strict, default limits
```
`encode` returns `string` for the text profile. The context profile needs `encodeContext` (below), so it can never be used by accident.

## 2. Advanced API: discriminated unions
```ts
type Target = 'llm' | 'machine';
type Level = 'fast' | 'balanced' | 'max';

interface CommonEncodeOptions {
  target?: Target;                        // default 'llm' ⇒ aiSafe true
  optimization?: Level;                   // default 'fast'
  deterministic?: boolean;                // default true
  tokenizer?: Tokenizer | 'heuristic';    // default 'heuristic'
  codecs?: Partial<Record<'seq'|'dict'|'rle'|'sparse'|'delta'|'ref', boolean>>;
  types?: Record<string /* JSON pointer pattern */, AONType>; // e.g. {'/orders/*/id':'uuid'}
  detectUuids?: boolean;                  // default false
  limits?: Partial<EncodeLimits>;
  verify?: boolean;                       // decode-and-compare; default false in prod, true in tests
}

interface TextEncodeOptions extends CommonEncodeOptions { profile?: 'text'; }
interface ContextEncodeOptions extends CommonEncodeOptions {
  profile: 'context';
  registry: { scope: Scope; base?: RegistrySnapshot; aliasLabels?: 'explicit' | 'implicit' }; // REQUIRED
}

declare function encode(value: unknown, opts?: TextEncodeOptions): string;
declare function encodeDetailed(value: unknown, opts?: TextEncodeOptions): EncodeResult<'text'>;
declare function encodeContext(value: unknown, opts: ContextEncodeOptions): EncodeResult<'context'>;

interface EncodeResult<P extends 'text' | 'context'> {
  payload: string;
  registry: P extends 'context' ? RegistrySnapshot : undefined;
  metadata: { formatVersion: '0.1'; profile: P; codecs: string[]; tokenizer: string; estimated: boolean };
  stats: { inputValues: number; bytes: number; tokens: number; baselineJsonTokens?: number; baselineCsvTokens?: number;
           planMs: number; emitMs: number; columns: ColumnDecision[] };
}

// decode: the context profile needs a registry at the type level
declare function decode(text: string, opts?: DecodeOptions): unknown;                      // rejects profile=context at runtime
declare function decodeContext(text: string, opts: DecodeOptions & { registry: RegistrySnapshot; scope: Scope }): unknown;

interface DecodeOptions {
  limits?: Partial<DecodeLimits>;
  strict?: true;                          // v0.1: only strict is offered
  outputTypes?: { decimal?: 'AONDecimal' | 'string'; datetime?: 'AONDateTime' | 'Date' | 'string'; bigint?: 'bigint' | 'string' };
  nullPrototype?: boolean;                // default false (own props still assigned safely)
}
```

## 3. Other functions
| Function | Signature (abridged) | Phase |
|---|---|---|
| `validate(text, opts?)` | → `{ok, errors: AONError[], profile, version}`; no materialization | 1 |
| `analyze(value, opts?)` | → per-column stats + recommended plan + estimated savings vs compact JSON / CSV | 3 |
| `inspect(text)` | → header, blocks, codecs, declared sizes (safe on untrusted input; limits apply) | 3 |
| `estimate(value, opts)` | → token estimates for candidate formats (aon, json, csv, yaml) | 4 |
| `compare(value, formats[], tokenizer)` | → table of bytes and tokens; benchmark helper | 4 |
| `createRegistry(scope)` / `createSessionRegistry(opts)` | registry factories | 2 |
| `resolveReference(alias, {registry, scope})` | → identifier | 2 |
| `createAON({ codecs, defaults })` | instance with custom codecs; `registerCodec` exists only on the instance | 5 |
| `encodeStream(asyncIterable, opts)` / `decodeStream(readable, opts)` | row-block streaming (Web Streams) | 5 |

## 4. Errors
```ts
class AONError extends Error { code: AONErrorCode; line?: number; column?: number; path?: string; detail?: Record<string, unknown>; }
```
Codes are listed in doc 05 §8 and are semver-stable. Removing or renaming a code is a MAJOR change.

## 5. Simple vs advanced: decision
Keep both in one package (a simple function plus options). Context and query are separate functions, not flags, because they have different required inputs and different guarantees. That rules out "Context Mode silently decodes without registry" at compile time (`decodeContext` requires `registry`) and at runtime (`decode` rejects `profile=context`).
