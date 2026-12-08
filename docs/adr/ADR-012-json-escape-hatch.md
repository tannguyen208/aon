# ADR-012 — `@json` escape hatch for irregular subtrees
**Status:** Proposed (evidence: E002)

## Context
In E002, AON's block lists cost **+33% (nested-api), +44% (irregular-objects) and +17% (large-dict)** more than compact JSON. That violates H6 (never more than compact JSON + 1%). Indentation and per-item `- ` markers are expensive for deep, non-uniform data.

## Decision
Any object-entry value (and the root) may be written as `@json <compact JSON>` on a single line. The optimizer picks it per subtree whenever it is cheaper. FAST mode decides by character count; BALANCED/MAX use the token estimate. The content is plain RFC 8259 JSON, decoded by a strict JSON parser with the same limits as the rest of the document. `@json` subtrees cannot carry AON references or typed columns, so the optimizer never uses it for a subtree that has them.

## Alternatives considered
- Nested field groups in table headers (`owner{login,type}`): only covers *uniform* nesting; more syntax.
- A keyed-table form for maps of uniform objects: still possible later (Q14); doesn't fix irregular data.
- Accepting the loss: violates H6.

## Advantages
One construct that models know well, and it guarantees JSON parity on any data. E002 shows +0.0% vs compact JSON on all three datasets, across every tokenizer.

## Disadvantages
A second syntax inside documents (mixed AON and JSON), and extended types are lost inside `@json` subtrees, which use the JSON value model only.

## Consequences
Doc 05 §5.1 gains the `@json` form. The decoder applies the depth, size and duplicate-key limits inside `@json` too (a strict JSON parser, not `JSON.parse` alone, in production). The fixtures gain `@json` cases.

## Validation requirements
E002 (done). E004 checks readability of mixed documents.

## Conditions for reconsideration
A native AON form for irregular data reaches JSON parity with no accuracy loss.
