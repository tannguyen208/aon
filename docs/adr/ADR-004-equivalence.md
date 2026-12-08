# ADR-004 — Exact vs semantic equivalence; lexical decimals opt-in
**Status:** Proposed

## Context
JS numbers have no lexical form. Preserving a lexical form exactly (e.g. 28.4400) only makes sense for decimal inputs.

## Decision
AON guarantees exact (≡) round-trip of the IR. Preserving lexical decimals requires `AONDecimal` input or a `decimal` column type. Plain numbers use the shortest round-trip form. −0, NaN and ±Inf are preserved through `f64`.

## Alternatives considered
- Always preserve number lexemes: needs a custom JSON parser for input, which is heavy.
- Semantic equivalence only (the JSON value model): loses exactness, which is AON's differentiator.

## Advantages
Exact wherever the value is representable. No hidden cost for plain numbers.

## Disadvantages
Users must opt in for decimals.

## Consequences
Negative zero round-trips as untyped `-0`. NaN and ±Inf need `%f64(…)` or an `f64` column.

## Validation requirements
Property tests over decimals and IEEE specials.

## Conditions for reconsideration
If users need lexeme-preserving JSON input, add a `parseJSONExact` helper.
