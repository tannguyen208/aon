# ADR-009 — ESM-only distribution
**Status:** Proposed

## Context
Dual CJS/ESM packages cause the dual-package hazard and double the build matrix. Recent Node versions can `require()` ESM (exact versions to be verified).

## Decision
Ship ESM only, with bundled `.d.ts` files.

## Alternatives considered
Dual CJS/ESM.

## Advantages
Simpler builds. Better tree-shaking.

## Disadvantages
Older CJS-only consumers, such as some NestJS setups, need a dynamic import.

## Consequences
The docs explain the `require(esm)` path.

## Validation requirements
Install smoke tests from CJS on Node 20.19+ and 22.12+.

## Conditions for reconsideration
Repeated, credible requests from adopters.
