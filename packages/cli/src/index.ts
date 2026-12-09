// `aon` command-line tool: JSON ⇄ AON conversion, validation and size comparison.
// Exit codes: 0 success, 1 invalid input data (AON or JSON), 2 usage error.
import { readFileSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { AONError, decode, encode, validate, type AONValue, type EncodeOptions } from "@aon-format/aon";

/** Side effects the CLI needs; replaced in tests. */
export interface CliIO {
  readStdin(): Promise<string>;
  readFile(path: string): Promise<string>;
  writeFile(path: string, text: string): Promise<void>;
  out(text: string): void;
  err(text: string): void;
}

const nodeIO: CliIO = {
  async readStdin() {
    const chunks: Buffer[] = [];
    for await (const c of process.stdin) chunks.push(c as Buffer);
    return Buffer.concat(chunks).toString("utf8");
  },
  readFile: (p) => readFile(p, "utf8"),
  writeFile: (p, t) => writeFile(p, t, "utf8"),
  out: (t) => void process.stdout.write(t),
  err: (t) => void process.stderr.write(t),
};

export const HELP = `aon — Adaptive Object Notation command-line tool

Usage:
  aon encode   [file.json] [-o out.aon] [--target llm|machine] [--no-codecs] [--no-types] [--no-refs] [--no-json-fallback]
  aon decode   [file.aon]  [-o out.json] [--indent N]
  aon validate [file.aon]
  aon stats    [file.json|file.aon]
  aon --help | --version

Reads standard input when no file is given (or the file is "-").

Commands:
  encode    JSON → AON. --target machine enables high-complexity codecs (smaller, harder for models to read).
  decode    AON → JSON (strict, bounded decoder). --indent 0 writes compact JSON (default 2).
  validate  Checks an AON document; prints "ok", or the error code and position. Exit code 1 when invalid.
  stats     Characters and UTF-8 bytes of JSON (compact and pretty) vs AON (llm and machine targets).
            These are sizes, not token counts; measure tokens with the tokenizer of your model.

Exit codes: 0 ok, 1 invalid input data, 2 usage error.
`;

function version(): string {
  try {
    const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version: string };
    return pkg.version;
  } catch {
    return "unknown";
  }
}

class UsageError extends Error {}

const utf8Bytes = (s: string) => new TextEncoder().encode(s).length;

function parseJSON(text: string, source: string): AONValue {
  try {
    return JSON.parse(text) as AONValue;
  } catch (e) {
    throw new InputError(`${source}: invalid JSON (${(e as Error).message})`);
  }
}
class InputError extends Error {}

/** Runs the CLI with the given arguments (without `node` and the script path) and returns the exit code. */
export async function main(argv: readonly string[], io: CliIO = nodeIO): Promise<number> {
  let parsed;
  try {
    parsed = parseArgs({
      args: [...argv],
      allowPositionals: true,
      strict: true,
      options: {
        output: { type: "string", short: "o" },
        target: { type: "string" },
        indent: { type: "string" },
        "no-codecs": { type: "boolean" },
        "no-types": { type: "boolean" },
        "no-refs": { type: "boolean" },
        "no-json-fallback": { type: "boolean" },
        help: { type: "boolean", short: "h" },
        version: { type: "boolean", short: "v" },
      },
    });
  } catch (e) {
    io.err(`aon: ${(e as Error).message}\nRun "aon --help" for usage.\n`);
    return 2;
  }
  const { values: o, positionals } = parsed;
  if (o.version) {
    io.out(`${version()}\n`);
    return 0;
  }
  const [command, file, ...extra] = positionals;
  if (o.help || !command) {
    io.out(HELP);
    return command || o.help ? 0 : 2;
  }

  try {
    if (extra.length) throw new UsageError(`unexpected argument "${extra[0]}"`);
    const source = file && file !== "-" ? file : "<stdin>";
    const input = file && file !== "-" ? await io.readFile(file) : await io.readStdin();
    const emit = async (text: string) => {
      if (o.output) await io.writeFile(o.output, text);
      else io.out(text);
    };

    switch (command) {
      case "encode": {
        if (o.target !== undefined && o.target !== "llm" && o.target !== "machine")
          throw new UsageError(`--target must be "llm" or "machine", got "${o.target}"`);
        const opts: EncodeOptions = {
          target: (o.target as "llm" | "machine" | undefined) ?? "llm",
          codecs: !o["no-codecs"],
          types: !o["no-types"],
          refs: !o["no-refs"],
          jsonFallback: !o["no-json-fallback"],
        };
        await emit(encode(parseJSON(input, source), opts) + "\n");
        return 0;
      }
      case "decode": {
        const indent = o.indent === undefined ? 2 : Number(o.indent);
        if (!Number.isInteger(indent) || indent < 0 || indent > 10) throw new UsageError("--indent must be an integer from 0 to 10");
        await emit(JSON.stringify(decode(input), null, indent || undefined) + "\n");
        return 0;
      }
      case "validate": {
        const r = validate(input);
        if (r.ok) {
          io.out("ok\n");
          return 0;
        }
        io.err(`${source}: ${r.error.message}\n`); // the message starts with the error code
        return 1;
      }
      case "stats": {
        let data: AONValue;
        let detected: string;
        try {
          data = JSON.parse(input) as AONValue;
          detected = "JSON";
        } catch {
          data = decode(input);
          detected = "AON";
        }
        const rows: [string, string][] = [
          ["JSON (pretty, 2 spaces)", JSON.stringify(data, null, 2)],
          ["JSON (compact)", JSON.stringify(data)],
          ["AON (target llm)", encode(data)],
          ["AON (target machine)", encode(data, { target: "machine" })],
        ];
        const base = rows[1]![1].length;
        const w = Math.max(...rows.map((r) => r[0].length));
        let text = `input: ${source} (${detected})\n\n${"format".padEnd(w)}  ${"chars".padStart(10)}  ${"bytes".padStart(10)}  vs compact JSON\n`;
        for (const [name, t] of rows) {
          const ratio = base ? `${((t.length / base) * 100).toFixed(1)}%` : "-";
          text += `${name.padEnd(w)}  ${String(t.length).padStart(10)}  ${String(utf8Bytes(t)).padStart(10)}  ${ratio.padStart(8)}\n`;
        }
        text += "\nSizes only, not token counts. Measure tokens with your model's tokenizer.\n";
        io.out(text);
        return 0;
      }
      default:
        throw new UsageError(`unknown command "${command}"`);
    }
  } catch (e) {
    if (e instanceof UsageError) {
      io.err(`aon: ${e.message}\nRun "aon --help" for usage.\n`);
      return 2;
    }
    if (e instanceof AONError) {
      io.err(`aon: ${e.code}: ${e.message}\n`);
      return 1;
    }
    if (e instanceof InputError) {
      io.err(`aon: ${e.message}\n`);
      return 1;
    }
    const err = e as NodeJS.ErrnoException;
    if (err?.code === "ENOENT" || err?.code === "EISDIR" || err?.code === "EACCES") {
      io.err(`aon: ${err.message}\n`);
      return 2;
    }
    throw e;
  }
}
