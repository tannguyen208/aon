# ADR-016 — Sub-tables inside column groups
**Status:** Accepted (released in 0.1.0-alpha.3)

## Context
A column group (ADR-014) required every sub-value to be a primitive or another group. When an array of objects sat inside a nested object, the whole group failed, and the column fell back to a JSON cell that repeated every key. Kubernetes-style manifests are a typical case: `spec.template.spec.containers[]`. E005 measured only −18.1% vs compact JSON on `k8s-manifests`.

## Decision
- A sub-field of a **top-level table column group** may be a sub-table (ADR-015):
  `spec{replicas,template{spec{containers[]{name,image,ports[]{containerPort}}}}}`.
- The sub-table takes one cell inside the group's cell sequence, with the same cell grammar: `[…|…]`, `[]`, `null` or `~`.
- **Plain groups inside sub-tables still cannot contain sub-tables.** The encoder writes those values as JSON values instead. This keeps sub-table rows flat and their parsing simple.
- **Decoder:** accepts `key[]{…}` inside a group's field list and decodes that cell as a sub-table.

## Evidence
E005 (`research/experiments/E005-library-token-study`), n=1000, o200k, round-trip exact:
- k8s-manifests: **−18.1% → −58.5%** vs compact JSON.
- All other datasets are unchanged.

## Consequences
- Grammar: inside a group's field list, a spec may be `key "[]{" spec {"," spec} "}"`.
- Tests: spec example E51, an encoder test, and a property arbitrary for groups containing arrays of objects.

## Conditions for reconsideration
Comprehension tests (E004) show that deep group/sub-table mixes are hard for models to read.
