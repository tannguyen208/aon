/** Stable error codes (doc 05 §9). Codes are part of the public contract; messages are not. */
export type AONErrorCode =
  | "AON_E_SYNTAX_INDENT"
  | "AON_E_SYNTAX_LINE_END"
  | "AON_E_SYNTAX_TRAILING_SPACE"
  | "AON_E_SYNTAX_HEADER"
  | "AON_E_SYNTAX_VALUE"
  | "AON_E_SYNTAX_CELL_COUNT"
  | "AON_E_COUNT_MISMATCH"
  | "AON_E_UNKNOWN_DIRECTIVE"
  | "AON_E_UNKNOWN_CODEC"
  | "AON_E_UNSUPPORTED_VERSION"
  | "AON_E_TYPE"
  | "AON_E_LIMIT_DOCUMENT_BYTES"
  | "AON_E_LIMIT_LINE_LENGTH"
  | "AON_E_LIMIT_DEPTH"
  | "AON_E_LIMIT_ARRAY_LENGTH"
  | "AON_E_LIMIT_TOTAL_VALUES"
  | "AON_E_LIMIT_STRING_LENGTH"
  | "AON_E_ALIAS_UNDEFINED"
  | "AON_E_ALIAS_REDEFINED"
  | "AON_E_REGISTRY_REQUIRED"
  | "AON_E_REGISTRY_MISMATCH"
  | "AON_E_DUPLICATE_KEY"
  | "AON_E_CYCLE"
  | "AON_E_UNSUPPORTED_VALUE"
  | "AON_E_CODEC_INVALID";

export interface AONErrorDetail {
  line?: number;
  column?: number;
  path?: string;
}

export class AONError extends Error {
  readonly code: AONErrorCode;
  readonly line?: number;
  readonly column?: number;
  readonly path?: string;

  constructor(code: AONErrorCode, message: string, detail: AONErrorDetail = {}) {
    const where =
      detail.line !== undefined
        ? ` (line ${detail.line}${detail.column !== undefined ? `:${detail.column}` : ""})`
        : detail.path
          ? ` (at ${detail.path})`
          : "";
    super(`${code}: ${message}${where}`);
    this.name = "AONError";
    this.code = code;
    if (detail.line !== undefined) this.line = detail.line;
    if (detail.column !== undefined) this.column = detail.column;
    if (detail.path !== undefined) this.path = detail.path;
  }
}

/** Shortens untrusted input before it goes into an error message (AGENTS.md S6). */
export function excerpt(s: string, max = 64): string {
  return s.length > max ? `${s.slice(0, max)}…` : s;
}
