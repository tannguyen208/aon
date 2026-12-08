# ADR-003 — No standalone columnar layout in v0.1
**Status:** Proposed

## Context
Columnar layouts help byte compressors and analytics. Their token savings over rows are unclear. They also need records rebuilt by index, which is likely a weakness for LLMs.

## Decision
Cells stay in rows. Whole-column codecs appear only in the header field spec.

## Alternatives considered
Choosing row or columnar layout dynamically per block (brief §7.3).

## Advantages
Simpler grammar. Matches the CSV and Markdown table layouts that models already know.

## Disadvantages
May miss some gains on aggregation-style tasks.

## Consequences
The optimizer chooses only per-column codecs, never the layout.

## Validation requirements
AI evaluation ablation Q8.

## Conditions for reconsideration
Columnar beats rows by ≥ 5% CPCA on aggregation tasks across ≥ 2 models.
