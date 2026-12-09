// Strict RFC 8259 parser for `@json` values and JSON cells: depth limit, duplicate-key rejection,
// prototype-safe objects. (JSON.parse silently accepts duplicate keys — not allowed in strict AON.)
import { AONError } from "../errors.ts";
import type { AONValue } from "../types.ts";
import { defineProp } from "./text.ts";

export function parseStrictJSON(text: string, maxDepth: number, line?: number, maxKeyLength = Infinity): AONValue {
  let i = 0;
  const fail = (msg: string): never => {
    throw new AONError("AON_E_SYNTAX_VALUE", `invalid JSON: ${msg}`, line !== undefined ? { line, column: i + 1 } : {});
  };
  const ws = () => {
    while (i < text.length && (text[i] === " " || text[i] === "\t" || text[i] === "\n" || text[i] === "\r")) i++;
  };
  const str = (): string => {
    const start = i;
    i++;
    while (i < text.length && text[i] !== '"') {
      if (text[i] === "\\") i++;
      else if (text.charCodeAt(i) < 0x20) fail("control character in string");
      i++;
    }
    if (i >= text.length) fail("unterminated string");
    i++;
    try {
      return JSON.parse(text.slice(start, i)) as string;
    } catch {
      return fail("bad string escape");
    }
  };
  const value = (depth: number): AONValue => {
    if (depth > maxDepth) throw new AONError("AON_E_LIMIT_DEPTH", `JSON nesting exceeds ${maxDepth}`, line !== undefined ? { line } : {});
    ws();
    const c = text[i];
    if (c === "{") {
      i++;
      const o: Record<string, AONValue> = {};
      const seen = new Set<string>();
      ws();
      if (text[i] === "}") {
        i++;
        return o;
      }
      for (;;) {
        ws();
        if (text[i] !== '"') fail("expected object key");
        const k = str();
        if (k.length > maxKeyLength)
          throw new AONError(
            "AON_E_LIMIT_STRING_LENGTH",
            `JSON key longer than maxKeyLength ${maxKeyLength}`,
            line !== undefined ? { line } : {},
          );
        if (seen.has(k))
          throw new AONError(
            "AON_E_DUPLICATE_KEY",
            `duplicate key ${JSON.stringify(k).slice(0, 66)} in JSON`,
            line !== undefined ? { line } : {},
          );
        seen.add(k);
        ws();
        if (text[i] !== ":") fail("expected ':'");
        i++;
        defineProp(o, k, value(depth + 1));
        ws();
        if (text[i] === ",") {
          i++;
          continue;
        }
        if (text[i] === "}") {
          i++;
          return o;
        }
        fail("expected ',' or '}'");
      }
    }
    if (c === "[") {
      i++;
      const a: AONValue[] = [];
      ws();
      if (text[i] === "]") {
        i++;
        return a;
      }
      for (;;) {
        a.push(value(depth + 1));
        ws();
        if (text[i] === ",") {
          i++;
          continue;
        }
        if (text[i] === "]") {
          i++;
          return a;
        }
        fail("expected ',' or ']'");
      }
    }
    if (c === '"') return str();
    const m = /^(?:-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null)/.exec(text.slice(i, i + 400));
    if (!m) return fail("unexpected token");
    i += m[0].length;
    if (m[0] === "true") return true;
    if (m[0] === "false") return false;
    if (m[0] === "null") return null;
    return Number(m[0]);
  };
  const v = value(1);
  ws();
  if (i !== text.length) fail("trailing characters");
  return v;
}

/** Length of the bracket-balanced JSON value starting at `start` (string-aware), or -1 if unbalanced. */
export function scanJSONValue(s: string, start: number): number {
  let depth = 0;
  let inStr = false;
  for (let j = start; j < s.length; j++) {
    const ch = s[j];
    if (inStr) {
      if (ch === "\\") j++;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === "[" || ch === "{") depth++;
    else if (ch === "]" || ch === "}") {
      depth--;
      if (depth === 0) return j - start + 1;
    }
  }
  return -1;
}
