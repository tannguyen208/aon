# ADR-005 — Portable TypeScript first; no WASM/native before profiling
**Status:** Accepted

## Context
Native code and WASM add build, distribution and security complexity.

## Decision
The core is pure TypeScript. WASM, native or SIMD code needs two things: a profiling report showing an end-to-end gain of at least 2× on a named bottleneck, and an ADR.

## Alternatives considered
A Rust core compiled to WASM from day one.

## Advantages
Runs on every runtime. Small bundle. Easy to contribute to.

## Disadvantages
Throughput may hit a ceiling.

## Consequences
Performance work starts with allocations and algorithms.

## Validation requirements
The targets in doc 12.

## Conditions for reconsideration
Targets are still missed after AON-052 and the profile is CPU-bound.
