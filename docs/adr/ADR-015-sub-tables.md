# ADR-015 — Sub-tables: arrays of objects inside table cells
**Status:** Accepted (released in 0.1.0-alpha.2)

## Context
After ADR-014, objects nested in table rows lost their repeated keys. Arrays of objects did not: `items`, `members` or `milestones` were written as JSON cells, repeating every key in every element. Org-chart-like data saved only 2–4% vs compact JSON (playground examples, o200k).

## Decision
- A column whose present values are all arrays of non-empty objects, with the same table eligibility as a top-level table (consistent key order, ≥30% field presence), is written as a **sub-table column**: `items[]{sku,qty,price:decimal}`.
- **Cell grammar:** `[row|row|…]`, each row being `cell,cell,…` in field order. `[]` is an empty array, `null` is null, and `~` means the key is absent.
- **Fields inside a sub-table:**
  - leaves, with types (`:uuid`, `:decimal`; `:uuid58` / `:hex64` in the machine target);
  - plain column groups;
  - nested sub-tables (depth ≤ 6 when encoding, ≤ 8 when decoding);
  - JSON values for irregular fields.
  A missing key inside a sub-row is `~`.
- **Not allowed inside a sub-table:**
  - value codecs (`=…`), because a sub-row has no row index;
  - `prefix=`, labels, references and `@key`.
- **Quoting:** inside a sub-table cell, strings containing `, | [ ] { } "` are quoted, on top of the normal rules.
- **Limits:** the decoder counts sub-rows against `maxTotalValues` and splits only outside quotes and brackets.

## Alternatives considered
- Positional JSON arrays (`[["S1",2],["S2",1]]`): keeps JSON quoting on every string.
- Indented child blocks under each row: breaks the one-row-per-line table model and costs indentation tokens (E001).
- Separate normalized tables with foreign keys: changes the document structure; possible later as an optimizer option.

## Evidence
E005 (`research/experiments/E005-library-token-study`, n=1000, o200k, vs compact JSON, library 0.1.0-alpha.2, round-trip exact):

| dataset | aon |
|---|---:|
| orders-nested (line items, discounts) | −47.3% |
| org-chart (teams → members → certifications, projects → milestones) | −38.8% |
| geojson (coordinate arrays, row-dependent geometry) | −15.7% (sub-tables do not apply) |

Before/after comparisons quoted during development came from an uncommitted scratch script and are not cited.

## Consequences
- Grammar: `spec = … | key "[]{" spec {"," spec} "}"`; cell `"[" [row {"|" row}] "]"`.
- Tests: spec examples E46–E50, encoder tests, and a sub-table property arbitrary (property testing caught a quoting bug for `"` inside sub-cells before release).

## Conditions for reconsideration
Comprehension tests (E004) show that sub-tables read worse than JSON cells for models.
