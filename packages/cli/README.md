# @aon-format/cli

Command-line tool for [AON (Adaptive Object Notation)](https://tannguyen208.github.io/aon/). It converts between JSON and AON, validates AON documents and compares sizes.

```sh
npx @aon-format/cli encode data.json -o data.aon      # JSON → AON
npx @aon-format/cli decode data.aon -o data.json      # AON → JSON (strict, bounded decoder)
npx @aon-format/cli validate data.aon                 # "ok", or the error code and line
cat data.json | npx @aon-format/cli stats             # sizes: JSON vs AON
```

## Commands
| Command | Input | Output |
|---|---|---|
| `encode [file]` | JSON | AON. Options: `--target llm\|machine`, `--no-codecs`, `--no-types`, `--no-refs`, `--no-json-fallback` |
| `decode [file]` | AON | JSON. Option: `--indent N` (default 2; `0` = compact) |
| `validate [file]` | AON | `ok`, or `AON_E_…` with the line |
| `stats [file]` | JSON or AON | Characters and UTF-8 bytes: JSON (pretty, compact) vs AON (llm, machine) |

- **Input and output:** without a file, or with `-`, the input is read from standard input. `-o FILE` writes to a file instead of standard output.
- **`--target machine`:** enables high-complexity codecs (delta, base58 UUIDs). The output is smaller, but harder for models to read (ADR-007).
- **`stats`:** reports **sizes, not token counts**. Token savings depend on the tokenizer, so measure with the tokenizer of the model you use.

## Exit codes
- `0`: success.
- `1`: invalid input data (an AON error code, or invalid JSON).
- `2`: usage error (unknown command or option, missing file).

## Programmatic use
```js
import { main } from "@aon-format/cli";
const code = await main(["encode", "in.json", "-o", "out.aon"]);
```

MIT License.
