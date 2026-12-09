import type { DecodeLimitsInput } from "./limits.ts";

/** Values AON can encode losslessly in v0.1: the JSON data model plus IEEE-754 specials (−0, NaN, ±Infinity). */
export type AONValue = null | boolean | number | string | AONValue[] | { [key: string]: AONValue };
export type AONObject = { [key: string]: AONValue };

export interface EncodeOptions {
  /**
   * `"llm"` (default): output meant to be read by a model. Only codecs that need no arithmetic beyond simple
   * row formulas are used. `"machine"`: also enables high-complexity codecs (delta, base58 UUIDs, hex→base64,
   * implicit alias labels) for maximum compression (ADR-007, ADR-013).
   */
  target?: "llm" | "machine";
  /** Column codecs (constant, seq, datetime seq, cycle, fmt, prefix). Default `true`. */
  codecs?: boolean;
  /** `:uuid` / `:decimal` column types for string columns that match exactly. Default `true`. */
  types?: boolean;
  /** Self-contained reference aliasing (`@:C` label columns + `ref(C)` columns). Default `true`. */
  refs?: boolean;
  /** Write a subtree as `@json …` when that is shorter (ADR-012). Default `true`. */
  jsonFallback?: boolean;
  /** Maximum input nesting depth. Default 64. */
  maxDepth?: number;
}

export interface Scope {
  tenant: string;
  session?: string;
}

/** Immutable registry snapshot that AON Context documents are pinned to by `rhash`. */
export interface RegistrySnapshot {
  readonly id: string;
  readonly scope: Readonly<Scope>;
  /** alias prefix → identifiers; alias `P<k>` is `namespaces[P][k-1]`. */
  readonly namespaces: Readonly<Record<string, readonly string[]>>;
  /** First 16 hex chars of SHA-256 over the canonical serialization of (scope, namespaces). */
  readonly hash: string;
}

export interface ContextEncodeOptions extends Omit<EncodeOptions, "refs"> {
  scope: Scope;
  /** Registry id written to the header. Default: `"r-" + hash`. */
  registryId?: string;
}

export interface ContextEncodeResult {
  payload: string;
  registry: RegistrySnapshot;
}

export interface DecodeOptions {
  limits?: DecodeLimitsInput;
}

export interface ContextDecodeOptions extends DecodeOptions {
  registry: RegistrySnapshot;
  scope: Scope;
}

export type ValidationResult = { ok: true } | { ok: false; error: import("./errors.ts").AONError };
