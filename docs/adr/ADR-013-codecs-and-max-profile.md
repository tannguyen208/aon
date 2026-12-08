# ADR-013 — Structure codecs (groups, JSON cells, keyed tables, cycle, fmt, prefix, datetime seq) and the aon-max profile
**Status:** Proposed. Token evidence: E002. Accuracy evidence still pending (E003/E004).

## Context
The goal is fewer tokens than JSON, CSV and other formats on every dataset with exploitable structure, while staying lossless. After ADR-012, AON matched compact JSON on nested data but did not beat it. It only tied CSV on series and log data.

## Decision
1. **Low-complexity structure forms (default profile):**
   - column groups `k{a,b}`;
   - JSON cells for non-uniform values inside tables;
   - keyed tables (`@key`) for maps whose values are uniform objects.
2. **Medium-complexity codecs (default profile for now, gated by E004):**
   - `seq(a,d,k)`;
   - `:datetime=seq(t0,step,k)`;
   - `cycle(…)`;
   - `fmt("tpl",seq(…))`;
   - `prefix="…"`.
3. **aon-max profile (machine use or agents with decode tools; never the `target:'llm'` default, ADR-007):** `delta`, `:uuid58`, `:hex64`, implicit labels `@:P=rows`.

Every codec is applied only after exact verification over all values. The decoder checks round-trips (E002: 0 failures).

## Evidence (E002, n=1000, 24 datasets, 6 tokenizers from 5 families)
| profile | geometric mean vs min(compact JSON, CSV) | wins |
|---|---|---|
| default `aon` | 0.636–0.677 | 23/24; ties only on random hex |
| `aon-max` | 0.477–0.538 | 24/24 |

Examples, default vs best baseline (o200k): nested-api −59%, irregular-objects −43%, large-dict −46%, timeseries −78%, logs −31%.

## Alternatives considered
- Indented block lists for nested data: +33–44% vs JSON (E002), rejected.
- `@json` alone: reaches parity only.
- Dictionary codec by default: small gain (E001).

## Advantages
Large lossless savings on common shapes (nested API responses, logs, series, maps). The default profile stays readable without arithmetic for groups, JSON cells and keyed tables.

## Disadvantages
- Medium codecs make the model compute values: row i of `seq`, timestamps from `datetime=seq`, templates in `fmt`.
- `prefix` makes the model join strings.
- These may cost accuracy, and **finding a row by value (e.g. "the entry at timestamp X") becomes inverse arithmetic**.

## Consequences
- E004 must measure each medium codec's accuracy. Any codec that fails the 2 pp gate moves to aon-max.
- Doc 05 §5.3, the 06 grammar and doc 08 are updated.

## Validation requirements
Round-trip property tests per codec. The E004 accuracy ablation.

## Conditions for reconsideration
A medium codec costs > 2 pp of accuracy, or raises cost per correct answer.
