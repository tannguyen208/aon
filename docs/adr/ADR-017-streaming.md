# ADR-017 — Streaming encode and decode
**Status:** Proposed (design only, not implemented)

## Context
`encode` returns one string and `decode` takes one string. For very large inputs, such as a 1M-row export or a log stream, this means:
- **Peak memory:** the whole document is held twice, once as the input string and once as the decoded value or output string.
- **Latency:** there is no output until the whole input has been processed. A consumer cannot forward the first rows to a model or a file while the rest is still being read.

Some format properties work against streaming:
- **Encoder:** column codecs (`=const`, `seq`, `cycle`, `fmt`, `prefix`, types) are chosen only after **exact verification over every value in a column** (AGENTS.md prohibited pattern 3). An encoder cannot write a table header before it has seen all of the table's rows.
- **Decoder:** tables are count-delimited (`@table(N)`) and rows are line-based, so a decoder *can* emit rows one at a time. References (`ref(C)`) may point forward, so they are resolved at the end of the document.

## Decision (proposed)
1. **Streaming output for `encode`.** Add `encodeLines(value, options): Iterable<string>`, which yields the document line by line from the same planner. Output is byte-identical to `encode(value, options).split("\n")`.
   - Analysis still needs the whole value. The gain is in memory: there is no single huge output string or line array.
   - The CLI can then write directly to a file or stdout.
2. **Incremental decoding of top-level table rows.** Add `decodeRows(source: AsyncIterable<string>, options): AsyncIterable<{ path: string; row: AONValue }>`. It reads chunks, splits lines, checks the same limits per line, and yields each row of a top-level table as soon as the row is complete.
   - A row that contains a `ref(…)` is held back until its namespace is known.
   - Non-table content at the top level is yielded as `{ path, value }` once complete.
3. **Streaming encode of unbounded input is not offered.** A row stream is chunked instead: `encodeChunks(rows, { chunkSize })` writes each chunk as its own `@table(k)` block under the same key. Each block has its own exact codecs.
   - This is valid AON today, as repeated keys in separate documents. The consumer concatenates the decoded rows.
   - It costs a header per chunk and gives up codec choices that span chunks. That trade-off is explicit, not hidden.

## Consequences
- **No grammar change:** all three APIs use the existing format.
- **Conformance:** the streaming decoder must produce exactly the same values and errors as `decode` on every conformance fixture and fuzz mutant (differential test).
- **Limits:** `maxTotalValues` and `maxExpandedLength` are counted across the stream.

## Conditions for implementation
- A user need for documents above roughly 50 MB, or for row-by-row forwarding to a model or tool.
- The differential test harness (`decode` vs streaming) exists first.
