# 04 — Architecture

## 1. Alternatives evaluated
| # | Architecture | Verdict | Reason |
|---|---|---|---|
| A | Large feature-rich grammar (columnar blocks, bit-packing, many codecs in text) | Rejected | Each construct adds LLM accuracy risk. E001: syntax-only codecs gain only 3–4% on id-heavy data |
| **B** | **Optimizer/registry library that emits compact JSON or CSV** (no new syntax) | **Fallback / kill-switch target** | Gets the alias savings (E001 F5), but the output can't be reversed without a side channel, and there is no typed exactness |
| **C** | **Minimal standalone AON grammar (doc 05) + optimizer + scoped registry** | **Selected (ADR-001)** | Reversible and typed. A raw table reaches CSV-level token cost (E001 F3). Codecs are added only when they pay |
| D | JSON superset (JSON5-like + tags) | Rejected | Keeps JSON's key repetition: +39% tokens vs CSV on uniform data [M] |
| E | Binary-first (CBOR) + text view | Rejected for MVP | LLMs need text. CBOR remains the binary recommendation (ADR-006) |

C contains B: the optimizer and registry are separate modules, so `toJSONModel(plan)` / CSV emitters can be added if G0 fails. The project would pivot without a rewrite.

## 2. Layered design
```
             ┌──────────────────────── Public API (encode/decode/validate/analyze…) ───────────────────────┐
             │                                                                                               │
 value ──► [IR builder] ──► [Analyzer] ──► [Optimizer/Planner] ──► [Codec emitters] ──► [Writer] ──► text
                 ▲                ▲               │  ▲                    ▲
                 │                │          [Cost model]──[Tokenizer adapter]
                 │                │               │
 value ◄── [Materializer] ◄── [Codec expanders + Limits guard] ◄── [Parser] ◄── [Lexer/line splitter] ◄── text
                                      ▲
                               [Registry (scoped)]  ◄── context profile only
```
Separation of concerns (Principle 16):
- **Serialization:** IR, writer, lexer, parser, materializer.
- **Compression:** codecs and optimizer. They only produce a *plan*; they never touch I/O.
- **Projection:** query layer. It produces a *new value* before encoding, so it never pretends to be lossless.
- **Retrieval:** registry and tools. They are injected explicitly and never fetched implicitly.

## 3. Module boundaries (single package, internal modules)
| Module | Owns | May depend on | Must not depend on |
|---|---|---|---|
| `ir/` | data model types, type detection, equality | — | everything else |
| `limits/` | `Limits` defaults, guards, counters | ir | codecs |
| `lexer/` | line splitting, indentation, tokens | limits | ir |
| `parser/` | AST from tokens, syntax errors | lexer, limits | codecs, registry |
| `codecs/` | codec registry; each codec = `{analyze, cost, emit, expand}` | ir, limits | parser internals, optimizer |
| `optimizer/` | analyzer stats, candidate selection, plan | ir, codecs, tokenizer (iface) | writer, parser |
| `writer/` | plan → text, quoting, canonical numbers | ir, codecs | optimizer |
| `decoder/` | AST + codecs + registry → value | parser, codecs, registry (iface), limits | optimizer, tokenizer |
| `registry/` | RequestRegistry, interfaces for external stores | ir | parser, writer |
| `tokenizer/` | `Tokenizer` interface + heuristic estimator | — | — (real tokenizers are optional peer adapters) |
| `api/` | public functions, option validation, errors | all above | — |

Package layout (ADR-008: start small, avoid premature fragmentation):
```
aon/
├── packages/
│   ├── aon/            # published core: src/{ir,limits,lexer,parser,codecs,optimizer,writer,decoder,registry,tokenizer,api}
│   └── cli/            # published later (Phase 6), depends on aon only
├── adapters/           # optional, separately published when needed: tokenizer-tiktoken, registry-redis (Phase 7)
├── spec/               # normative spec + conformance fixtures (valid/, invalid/, roundtrip/)
├── bench/              # private workspace: datasets/, harness/, ai-eval/, results/ (gitignored raw)
├── research/           # disposable experiments (E001…) — never imported
├── docs/               # planning/, adr/, guides
└── AGENTS.md
```
Subpath exports: `aon` (encode/decode/validate), `aon/registry`, `aon/analyze`, `aon/query`. Tree-shakable; codecs registered via static imports, so unused ones drop out with `sideEffects: false`.

## 4. Key internal contracts
```ts
interface Codec<Stats = unknown> {
  id: string;                         // 'raw' | 'const' | 'seq' | 'dict' | 'rle' | 'sparse' | 'delta' | 'ref'
  complexity: 'low' | 'medium' | 'high';
  appliesTo(col: ColumnView): boolean; // cheap type check
  analyze(col: ColumnView, budget: Budget): Stats | null; // null = not applicable (exact verification, never inference)
  cost(stats: Stats, ctx: CostContext): CostEstimate;
  emit(stats: Stats, w: Writer): void;
  expand(node: CodecNode, guard: LimitsGuard): ColumnSource; // must check declared size before allocating
}
```
`ColumnSource` is lazy (an index → value function plus a length). The materializer pulls values, so `@seq` and `@all` stay O(1) memory until the value is materialized.

## 5. Data flow guarantees
1. Every encoder plan is **verified**: in debug, CI and `verify: true` mode the encoder decodes its own output and compares under exact equality (doc 07 §6). Default production mode verifies each codec's `analyze` precondition exactly (e.g. every value matches `seq`) rather than doing a full re-decode.
2. The decoder is single-pass over lines with an explicit stack (no recursion). Depth is limited.
3. A registry is only ever passed as an argument. Modules hold no global mutable state.

## 6. Extension mechanism
`registerCodec()` is available only in a `createAON({codecs:[…]})` instance, never globally (this prevents supply-chain or global-state poisoning). Unknown directives in a document give `AON_E_UNKNOWN_DIRECTIVE` unless the directive is in the reserved `@x-` namespace and `allowUnknownExtensions` lists it. Codecs in a document must be declared in the `@aon` header `codecs=` list, so a decoder can reject unsupported documents before parsing the body.

## 7. Dependency graph (implementation order)
```
ir ─► limits ─► lexer ─► parser ─┐
 │                               ├─► decoder ─┐
 ├─► codecs(raw,const,seq) ──────┤            ├─► api ─► cli
 │        └─► writer ────────────┘            │
 ├─► registry(request) ───────────────────────┘
 └─► tokenizer(iface) ─► optimizer(FAST) ─► (BALANCED/MAX later)
bench/datasets ─► bench/harness ─► bench/ai-eval      (parallel track from Phase 0)
spec fixtures ─► conformance tests                    (parallel track, gates parser/writer)
```
Critical path: ir → limits → lexer → parser → decoder → api. The writer and codecs can run in parallel once `ir` is frozen.
