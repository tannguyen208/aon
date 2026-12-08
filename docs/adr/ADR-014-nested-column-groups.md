# ADR-014 — Nested column groups with leaf codecs
**Status:** Accepted (released in 0.1.0-alpha.1)

## Context
Column groups `owner{login,type}` only accepted *flat* objects. Any object nested one level deeper (for example `shipping.address`) fell back to a JSON cell, which repeats every key on every row. On nested documents AON saved only 2–9% vs compact JSON (playground examples, o200k).

## Decision
- A column group may contain nested groups: `shipping{method,address{city,geo{lat,lng},country=VN}}`.
- A group applies when every row holds a non-empty plain object with the same key order, and every sub-value is either primitive in all rows or itself a group (recursively, maximum depth 8).
- Leaves inside a group use the normal column codecs and types: constant (`country=VN`), `seq`, `fmt`, `prefix`, `:decimal`, `:uuid`; in the machine target also delta, uuid58 and hex64.
- Labels (`@:P`), references (`ref(P)`) and `@key` are not allowed inside a group.
- Cells are written depth-first in spec order. The decoder rebuilds the nested objects with exact key order.

## Alternatives considered
- Dotted column names (`shipping.address.city`): ambiguous with keys that contain dots.
- JSON cells only: repeat keys on every row (the status quo).
- Tables inside cells for arrays of objects: still open. This is the next step for org-chart-like data.

## Evidence (playground examples, o200k, vs compact JSON)
| example | before | after |
|---|---|---|
| order documents | −20% to −21% | −29% to −30% |
| deployment manifests | −6% to −9% | −13% to −18% |
| GeoJSON, org chart | unchanged | unchanged (arrays of objects or row-dependent shapes) |

## Consequences
- Format 0.1 grammar: `group-spec = key "{" spec {"," spec} "}"`, where a spec is a leaf spec or a group. Documents written by 0.1.0-alpha.0 decode unchanged.
- Tests: spec examples E43–E45, encoder tests, and a nested-table property arbitrary.

## Conditions for reconsideration
Accuracy evaluation (E004) shows deep groups hurt comprehension compared with JSON cells.
