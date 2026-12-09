# AGENTS.md — Rules for all AON implementation agents

Read first: `docs/planning/00_EXECUTIVE_SUMMARY.md`, `04_ARCHITECTURE.md`, `05_FORMAT_SPECIFICATION.md`, `18_TASK_BACKLOG.md`, `docs/adr/`.

## 1. Vision (one paragraph)
AON (codename) is an adaptive, lossless, token-aware, reference-aware serialization layer for AI systems. It is a **standalone text format** (doc 05, doc 06) plus a reversible transformation and registry layer (ADR-001). It succeeds only if it lowers **cost per correct answer**. Fewer characters or tokens alone is not success. The project is currently gated: implementation beyond Phase 0 waits for ADR-011 (G0).

## 2. Architecture boundaries
- Follow the module dependency table in doc 04 §3. `ir` depends on nothing. `parser` never imports `codecs` internals or `registry`. `optimizer` never imports `parser`/`writer`. `api` is the only module that wires everything together.
- One published core package (`packages/aon`) + `packages/cli` + optional `adapters/*` (ADR-008). Do not create new packages without an ADR.
- Edit only the paths listed in your task's `owns`. Shared files (`src/index.ts`, `src/api/*`, root `package.json`) belong to that phase's integrator task.
- `research/` is disposable. Never import it from `packages/`.

## 3. Coding conventions
- TypeScript `strict`, ESM, Node ≥ 20 + browser-compatible core (no `node:` imports in `packages/aon/src`, except behind adapter boundaries).
- No `any` in public types. Use discriminated unions for options (doc 11).
- Errors: always `AONError` with a code from doc 05 §8. Add new codes only with a spec update.
- Iterative algorithms for anything driven by input depth. No recursion over untrusted structure.
- Hot loops: no per-cell closures, no regex with backtracking on unbounded input, no `+=` string building inside nested loops without benchmark evidence.
- Assign object properties from parsed input through `defineProp` (`shared/text.ts`), never a bare `obj[key] = value`. It uses `Object.defineProperty` for every key that exists on `Object.prototype` (`__proto__`, or anything planted by pollution), and plain assignment for every other key on fresh `{}` objects (no setter can intercept those).

## 4. Dependency rules
- `packages/aon`: **zero runtime dependencies.** Adding one requires an ADR.
- Dev dependencies are allowed when pinned exactly. Benchmark baselines live only in `bench/`.
- Tokenizers and registry backends are optional adapters, never core dependencies.

## 5. Testing requirements
- Every change has unit tests. Format-affecting changes also update `spec/fixtures` and golden files, with an ADR link.
- Run property tests for round-trip invariants: `decode(encode(x)) ≡ x`, `decodeContext(p, reg) ≡ x`, projection invariant.
- Every new codec needs: an exact-applicability test (never applied to non-matching data), an expansion-limit test, a malformed-argument test, and a combination test with other codecs.
- Security changes need a regression test that references a threat id (T1–T20).

## 6. Performance requirements
- No regression > 10% on the perf corpus without a justified note in the PR.
- FAST mode must stay O(N) with constant work per cell.
- In deterministic mode, budgets are counted in work units, never wall-clock time.

## 7. Security requirements
- S1 Never use `eval`, `new Function`, dynamic `import()` of computed specifiers, or a regex built from document content.
- S2 Validate declared sizes against limits **before** allocating.
- S3 Strict parsing is the only mode in v0.1.
- S4 Aliases are not authorization. Every reference resolution checks tenant, registry id and rhash. Never fall back to another registry.
- S5 Never present serialization as a prompt-injection defense.
- S6 Error messages must not echo more than 64 characters of input values.

## 8. Format compatibility rules
- F1 A document without an `@aon` header is AON 0.1 core (text profile, no non-core codecs). Every conforming decoder must decode it identically.
- F2 For JSON-model inputs, `decode(encode(x))` must be exactly equal to x, and semantically equal to `JSON.parse(JSON.stringify(x))`.
- F3 A new syntax, codec, type or changed meaning needs an ADR plus a format version bump (MINOR = additive, MAJOR = breaking).
- F4 Error codes are stable. Never rename them.

## 9. Benchmark integrity rules
- B1 **Never invent, estimate-and-present, or round up benchmark results.** Every number cites a results file produced by a committed script.
- B2 Compare equal capabilities. Give baselines the same format-independent preprocessing (aliasing, projection).
- B3 Never credit savings from omitted fields, external registries or projection to AON syntax. Report them in separate scenarios.
- B4 Count all overhead: headers, legends, primers, tool schemas, registry bytes.
- B5 Do not change methodology after seeing results. Log deviations from `bench/PREREG.md`.
- B6 Publish negative results.
- B7 Measure actual token counts with named tokenizers. Never use a chars/4 ratio in reported results.

## 10. Documentation requirements
- Public APIs have TSDoc with an example. The examples are doctested.
- Label claims in docs as verified, measured, theoretical, assumption, target or open question (doc 00 legend).
- Update the relevant planning doc or ADR when an implementation deviates from it.

## 11. Definition of done
- [ ] Acceptance criteria of the task met; tests listed in the task exist and pass
- [ ] typecheck, lint, unit, conformance, property (1e5), security and fuzz (10 min) green
- [ ] No new runtime dependency; bundle budget respected
- [ ] Golden files unchanged, or changed with an ADR / format-change label
- [ ] Docs and TSDoc updated; claims labeled
- [ ] Only files in the task's `owns` were modified (or the integrator was coordinated)

## 12. Prohibited patterns
Agents must not:
1. Invent benchmark results.
2. Introduce lossy transformations into lossless profiles (any lossy path must be an explicit, clearly named option).
3. Assume input IDs are sequential, or infer sequences, UUIDs or timestamps without exact verification of every value.
4. Silently coerce data types.
5. Perform hidden network, database or Redis lookups (core has zero I/O).
6. Resolve references outside their authorized scope.
7. Add unnecessary dependencies.
8. Introduce breaking syntax changes without an ADR.
9. Optimize for character count while ignoring actual token counts.
10. Claim universal superiority over existing formats.
11. Enable high-complexity codecs (delta, many-run RLE, base-N UUIDs) in `target:'llm'` defaults (ADR-007).
12. Start a later-phase task before its phase's prerequisites and gate are satisfied.
