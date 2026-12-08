# ADR-007 — AI-safe defaults exclude high-complexity codecs
**Status:** Proposed

## Context
Compact formats have shown accuracy loss in agentic use (arXiv:2605.29676). Delta and RLE need arithmetic or counting to read.

## Decision
With `target:'llm'` (the default), the encoder uses only low-complexity constructs plus `seq`.
- dict, sparse and implicit labels are allowed only after their CPCA gate passes.
- delta, rle and base-N UUIDs are allowed only when `tools.decode` is available.

## Alternatives considered
Token-optimal output by default.

## Advantages
Protects accuracy. Behaviour is predictable.

## Disadvantages
Some token savings go unused by default.

## Consequences
The cost model carries error priors. Each codec has a gate in AON-041.

## Validation requirements
AI evaluation for each codec.

## Conditions for reconsideration
Evaluation shows a codec is non-inferior (within 2 pp) and lowers CPCA.
