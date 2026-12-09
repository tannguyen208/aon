# 14 — Security Threat Model

## 1. Scope and assets
Assets: host process availability (CPU, memory), data integrity (exact round-trip), tenant data confidentiality (registries), and downstream LLM behaviour.
Trust boundaries: (B1) untrusted AON text → decoder; (B2) untrusted JS values → encoder; (B3) registry stores; (B4) AON content → LLM context; (B5) LLM tool calls → query layer.
Attackers: a malicious payload author, a malicious tenant in a multi-tenant service, a poisoned registry or cache, and prompt-injection content inside data values.

## 2. Threats (STRIDE-tagged) and mitigations
| # | Threat | B | Mitigation | Test |
|---|---|---|---|---|
| T1 | Expansion bomb (`items[1e12]{a=true}:`, huge rle counts, sparse N) | B1 | Declared sizes checked **before allocation**: `maxArrayLength` (default 1M), `maxTotalValues` (10M), `maxExpansionRatio` (1000 values per input byte for codec-expanded columns), `maxDecodedBytes` (64 MiB). Lazy ColumnSource | E22, fuzz |
| T2 | Deep nesting / recursion | B1, B2 | Iterative parser; `maxDepth` 64; encoder cycle check (WeakSet) + depth limit | property test 10k depth |
| T3 | Huge lines / documents | B1 | `maxDocumentBytes` 16 MiB, `maxLineLength` 1 MiB, `maxKeyLength` 1 KiB, `maxStringLength` 1 MiB | |
| T4 | Integer overflow / precision loss | B1 | counts parsed as safe integers (reject > 2^53−1 lexically before Number()); bigint/decimal paths; seq/delta overflow → error | E34 |
| T5 | Prototype pollution (`__proto__`, `constructor`) | B1 | assign via `Object.defineProperty` (own, enumerable, writable); never `obj[key] = v` on keys from input; optional null-prototype objects; test that `({}).polluted` stays undefined | E20 |
| T6 | Duplicate keys (parser-differential attacks) | B1 | strict error | E33 |
| T7 | Unicode ambiguity: lone surrogates, invalid UTF-8, bidi controls, homoglyph keys | B1 | reject lone surrogates and invalid UTF-8 (`TextDecoder('utf-8', {fatal:true})`); no normalization (exactness); `inspect` warns on bidi/zero-width chars in keys | Unicode corpus |
| T8 | ReDoS | B1 | no regex on unbounded input with backtracking; type lexers are hand-written state machines or anchored linear regexes reviewed in CI (`safe-regex` style check) | fuzz with timing |
| T9 | Malicious dictionaries / huge codec headers | B1 | `maxDictEntries` (decoder 4096), `maxHeaderFieldSpecs` 1024, codec argument count ≤ declared N | |
| T10 | Code execution | B1, B5 | no eval/Function/dynamic import; codec set closed per instance; predicate DSL is a data AST | lint rule ban + grep in CI |
| T11 | Cross-tenant reference resolution | B3 | registry scope check (tenant mandatory) + rhash pin; no fallback lookup; aliases ≠ credentials; the tool layer authorizes each entity | multi-tenant tests |
| T12 | Registry poisoning / cache poisoning | B3 | content-addressed immutable snapshots; verify hash on load; tenant-prefixed keys; schema caches keyed by tenant | |
| T13 | Registry expiry / inconsistency | B3 | hard error, no partial decode, no re-aliasing | |
| T14 | Untrusted schema / types | B1 | types come only from the document's closed grammar; no external schema fetch in core | |
| T15 | Decompression bomb (if gzip/zstd wrappers are used) | B1 | out of core. Adapter docs require streaming decompression with an output cap ≤ `maxDocumentBytes` | |
| T16 | CPU exhaustion in encoder (adversarial input to the optimizer) | B2 | work-unit budgets; `maxInputValues`; FAST default | adversarial dataset |
| T17 | Prompt injection in values | B4 | **AON does not defend against this.** Values are data; quoting keeps them from breaking structure (no row/field injection via delimiters or newlines, thanks to doc 05 §3 quoting, JSON escapes and count-delimited rows). Guidance: treat model output as untrusted; keep tool permissions minimal; don't put secrets in context | structure-injection fuzz: values with `\n`, `,`, `@aon`, `%dec(` must round-trip as strings |
| T18 | Structure smuggling (a value that looks like a directive) | B1, B4 | encoder quotes leading `@ % ~ #`; directives only recognized after the `@aon` header, at defined positions | E17, E31 |
| T19 | Information leakage via error messages | B1 | errors include line/column/path, never full values beyond 64 chars | |
| T20 | Supply chain | — | 0 runtime deps; lockfile; provenance-signed npm publish; 2FA; CodeQL | release checklist |

## 3. Default limits (decoder)
**Implemented in 0.1 [V]** (`packages/aon/src/limits.ts`):
- `maxDocumentLength` 16 Mi characters;
- `maxLineLength` 1 Mi;
- `maxDepth` 64 (hard ceiling 1000);
- `maxArrayLength` 1M;
- `maxTotalValues` 10M;
- `maxStringLength` 1 Mi;
- `maxExpandedLength` 64 Mi characters (string data produced by codecs, prefixes and references; this replaces `maxDecodedBytes` / `maxExpansionRatio`);
- `maxKeyLength` 1024;
- `maxDictEntries` 4096;
- `maxHeaderFieldSpecs` 1024;
- `maxAliasNamespaces` 64.

A limit can be set to `Infinity` only together with `unsafeUnlimited: true`. The block below is the original target list; `maxDocumentBytes`, `maxDecodedBytes` and `maxExpansionRatio` are covered by the limits above.

```ts
{ maxDocumentBytes: 16_777_216, maxLineLength: 1_048_576, maxDepth: 64, maxArrayLength: 1_000_000,
  maxTotalValues: 10_000_000, maxDecodedBytes: 67_108_864, maxStringLength: 1_048_576, maxKeyLength: 1024,
  maxDictEntries: 4096, maxHeaderFieldSpecs: 1024, maxExpansionRatio: 1000, maxAliasNamespaces: 64 }
```
Every limit is configurable. Raising a limit to `Infinity` requires `unsafeUnlimited: true`.

## 4. Statements AON documentation must make
1. Serialization is not a prompt-injection defense.
2. Aliases are not authorization.
3. The context profile requires the matching registry; without it, data is unrecoverable by design.
4. Strict parsing is the default and the only mode in v0.1.
