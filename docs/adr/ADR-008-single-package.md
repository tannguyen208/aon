# ADR-008 — Single core package; avoid monorepo fragmentation
**Status:** Accepted

## Context
The brief's 13 packages would multiply versioning work and API surface before the project has a single user.

## Decision
Publish one core package with internal modules and subpath exports. The CLI and optional adapters are separate packages. `bench`, `spec` and `research` are private workspaces.

## Alternatives considered
- A 13-package monorepo: rejected.
- One package that also contains the CLI: rejected, because it would pull Node-only dependencies into browser bundles.

## Advantages
Simple releases. Tree-shaking still works. Lint rules (import restrictions) enforce the internal boundaries.

## Disadvantages
Module boundaries depend on lint rules rather than package boundaries.

## Consequences
An `eslint-plugin-boundaries` config (or equivalent) encodes doc 04 §3.

## Validation requirements
CI lint.

## Conditions for reconsideration
A module gets independent consumers, e.g. the registry is used without the codecs.
