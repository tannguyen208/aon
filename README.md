# AON — Adaptive Object Notation

Token-efficient, lossless, reference-aware text serialization for AI systems.

**[Website & get started](https://tannguyen208.github.io/aon/) · [Playground](https://tannguyen208.github.io/aon/playground/) · [npm](https://www.npmjs.com/package/@aon-format/aon)**

> **Alpha.** Format 0.1, library `0.1.0-alpha`. Token savings are measured. Model comprehension accuracy is **not yet measured** (see [Roadmap](#roadmap)).

```text
users: @table(3) id:uuid,name,dept,active=true,joined:datetime=seq(2026-01-03T10:00:00Z,86400s)
2f0c4a1e-8b7d-4c3a-9e21-5d6f7a8b9c01,An,Engineering
7b1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f,Binh,Sales
c3d4e5f6-a7b8-4c9d-8e0f-1a2b3c4d5e6f,Chi,Engineering
```
This is real output of `encode()`. Columns where every row has the same value (`active`) or a verified sequence (`joined`, one day apart) take no cells. `decode()` returns the original objects exactly.

## Why AON
- **Fewer tokens without loss.** On 24 synthetic datasets measured with 7 tokenizers (OpenAI, Llama 3, Qwen2.5, Mistral, DeepSeek and Gemini), AON uses **0.64–0.68×** the tokens of the better of compact JSON and CSV (geometric mean, n = 1000). It wins on 23 of 24 datasets and ties on random hex. The high-compression `machine` target reaches **0.48–0.54×**. [Results](research/experiments/E005-library-token-study/summary.md)
- **Exact round-trip.** Codecs are applied only after every value has been verified. Decimal scale, `-0` and `NaN` are preserved. Key order is preserved.
- **Reversible references.** Repeated foreign-key UUIDs become short aliases that decode back exactly. An optional context profile keeps ids in a hash-pinned, tenant-scoped registry.
- **Safe to decode.** Strict grammar, stable error codes, resource limits checked before allocation, no code execution.

## Packages
| Path | Description |
|---|---|
| [`packages/aon`](packages/aon) | `@aon-format/aon`: the library (zero runtime dependencies) |
| [`packages/cli`](packages/cli) | `@aon-format/cli`: the `aon` command (encode, decode, validate, stats); not yet on npm |
| [`site`](site) · [`playground`](playground) | Website: home / get started and the browser playground. `node site/build.mjs` → static site in `site/dist/` |
| [`bench`](bench) | Dataset generators, tokenizer adapters, AI evaluation harness (private) |
| [`research`](research) | Disposable experiments (E001, E002) with reproducible results |
| [`docs/planning`](docs/planning) | Specification draft, architecture, threat model, benchmark methodology, roadmap |
| [`docs/adr`](docs/adr) | Architecture decision records |

The format specification draft is [`docs/planning/05_FORMAT_SPECIFICATION.md`](docs/planning/05_FORMAT_SPECIFICATION.md), with the grammar in [`06_GRAMMAR.ebnf`](docs/planning/06_GRAMMAR.ebnf).

## Quick start
```sh
npm install @aon-format/aon
```
```ts
import { encode, decode } from "@aon-format/aon";
const text = encode({ users: [{ id: 1, name: "An" }, { id: 2, name: "Binh" }, { id: 3, name: "Chi" }] });
// users: @table(3) id=seq(1,1),name
// An
// Binh
// Chi
decode(text);
```

## Development
Node ≥ 22 is needed for development; the library itself supports Node ≥ 20.
```sh
npm install
npm test            # library tests (spec examples, round-trip properties, security)
npm run test:bench  # benchmark harness tests
npm run lint && npm run test:types && npm run format:check
npm run check:package   # build + publint + attw
```
See [CONTRIBUTING.md](CONTRIBUTING.md) and the agent rules in [AGENTS.md](AGENTS.md).

## Roadmap
- [x] Phase 0: research, standalone grammar, token study (E001/E002), evaluation harness
- [x] Library alpha: encoder/decoder, codecs, references, context profile, limits
- [ ] Accuracy pilot (E003) and grammar ablation (E004). Medium codecs that cost accuracy move to the `machine` target.
- [x] Docs site and playground; CLI (`packages/cli`); internal security review ([report](docs/security/REVIEW-2026-12-09.md))
- [ ] Streaming ([ADR-017](docs/adr/ADR-017-streaming.md), proposed)
- [ ] Spec 1.0: see the gates in [doc 23](docs/planning/23_SPEC_1_0_READINESS.md)

## License
[MIT](LICENSE)
