# Contributing to AON

Thanks for helping! Please read [AGENTS.md](AGENTS.md). Its rules apply to human and AI contributors alike, especially the benchmark-integrity and security rules.

## Setup
```sh
npm install          # Node ≥ 22 for development
npm test             # library tests
npm run test:bench   # benchmark harness tests
```

## Pull requests
- **The PR title must be a [Conventional Commit](https://www.conventionalcommits.org/)**, e.g. `feat(aon): add rle encoder`, `fix(aon): reject … `. The release changelog is generated from these titles, and PRs are squash-merged.
- **CI must pass:** format, lint, typecheck, tests on Node 22/24, package checks, and a Node 20 smoke test.
- **Format changes** (new syntax, codecs or types, or a changed meaning) need:
  - an ADR in `docs/adr/`;
  - an update to `docs/planning/05_FORMAT_SPECIFICATION.md` and `06_GRAMMAR.ebnf`;
  - spec-example tests.
- **New codecs** need four tests: one showing it applies only to exactly matching data, an expansion-limit test, a malformed-argument test, and a round-trip test in combination with other codecs.
- **Dependencies:** `packages/aon` must keep **zero runtime dependencies**. Dev dependencies are pinned exactly.
- **Benchmark numbers:** never edit them by hand. They come from committed scripts (`research/`, `bench/`) and their generated result files.

## Releasing (maintainers)
1. Bump `packages/aon/package.json` → `version` and commit it (`chore(release): v0.1.0-alpha.1`).
2. Tag and push: `git tag v0.1.0-alpha.1 && git push --tags`.
3. The `Release` workflow verifies everything, publishes to npm with provenance (0.x releases go to `latest`; from 1.0, pre-releases go to `next`), and creates the GitHub release.
