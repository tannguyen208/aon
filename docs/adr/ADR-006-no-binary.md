# ADR-006 — No AON Binary profile; recommend CBOR
**Status:** Accepted

## Context
LLMs do not read binary, and existing formats already serve machine transport well.

## Decision
There is no AON Binary profile. For machine transport or storage, recommend CBOR (RFC 8949, with tags for bignum, decimal, datetime and UUID) or MessagePack. For analytics, recommend Arrow or Parquet. An optional `toCBOR(ir)` adapter may come later.

## Alternatives considered
A custom binary profile that uses the same codecs.

## Advantages
No new binary format to secure and maintain.

## Disadvantages
No single format covers both text and binary.

## Consequences
The S5/S6 benchmarks compare AON text against these formats honestly.

## Validation requirements
None.

## Conditions for reconsideration
A measured need that CBOR or Arrow cannot meet, e.g. demand for a registry-aware binary format from at least 3 integrators.
