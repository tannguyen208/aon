# ADR-002 — Syntax: `@`-keyword blocks, count-delimited unindented rows, column specs, `%` literals
**Status:** Proposed

## Context
The syntax has to be cheap in tokens, readable for LLMs, unambiguous to parse without lookahead heuristics, and free of collisions with data. E001's `delim.mjs` measured that row indentation costs 1 token per row, that `|` costs 1 more token per row than `,` after hex cells, and that tab costs the same as `,`.

## Decision
- Objects: `key: value`, with nesting by 2-space indentation. Object values run to the end of the line, so colons, commas and timestamps need no quoting.
- Tables: `key: @table(N) spec,spec`, followed by **exactly N rows at the header's own depth (unindented)**, with `,` as the delimiter (tab optional).
- Lists: `@list(N)`, either as a block of `- ` items or inline.
- Column specs: `name:type`, `name=codec`, and `@:P` as an alias label.
- Typed literals: `%tag(payload)`. The absent cell is `~`.
- Structural keywords use the `@` sigil. Encoders quote strings that start with `@ % ~ # " [ {` or `- `.
- The `@aon` header is optional. It is required for non-core codecs, the context profile and `delim=tab`.

## Alternatives considered
- Indented rows: rejected (+1 token per row, measured).
- `|` delimiter: rejected (+1 token per row after hex cells, measured).
- `, ` or ` | `: rejected (+1 token per row).
- Per-cell type tags: rejected (token cost).
- Byte-length-prefixed blocks: rejected (unreadable, fragile).
- Directive lines inside table bodies: rejected (they hide fields away from the header and lose key order).

## Advantages
A raw table costs the same as CSV. Block ends are determined by counts, which also catch truncation and let sizes be checked before allocation. Each field is described in one place.

## Disadvantages
Unindented rows may make block boundaries less visually obvious to models (Q5). The `@table(N)` wording costs about 4 tokens per table.

## Consequences
The parser counts rows rather than relying on indentation. E004 tests readability.

## Validation requirements
Fixtures E1–E39. E004 ablations (Q1, Q5, Q12, Q13).

## Conditions for reconsideration
E004 shows indented rows or another delimiter win on cost per correct answer.
