/** Decoder resource limits (doc 14 §3). Every limit is checked before the corresponding allocation. */
export interface DecodeLimits {
  /** Maximum document size in UTF-16 code units (≈ characters). */
  maxDocumentLength: number;
  maxLineLength: number;
  /** Maximum nesting depth (indentation levels and JSON nesting). Hard ceiling: 1000. */
  maxDepth: number;
  /** Maximum declared row/item count of a single table or list. */
  maxArrayLength: number;
  /** Maximum number of values the whole document may expand to (codec expansion included). */
  maxTotalValues: number;
  maxStringLength: number;
  /**
   * Maximum total characters of string values that are not written out in the document: produced by codecs
   * (constants, `cycle`, `fmt`, `dict`, datetime sequences), `prefix=` and alias references. Bounds expansion bombs
   * such as a 100 KB `fmt` template repeated over many rows (T1). Exceeding it is AON_E_LIMIT_TOTAL_VALUES.
   */
  maxExpandedLength: number;
  /** Maximum length of one object key (entries, table columns, keyed-table keys, JSON). AON_E_LIMIT_STRING_LENGTH. */
  maxKeyLength: number;
  /** Maximum entries of one `:dict(…)` column dictionary (T9). AON_E_LIMIT_ARRAY_LENGTH. */
  maxDictEntries: number;
  /** Maximum field specs in one table header, nested groups and sub-tables included (T9). AON_E_LIMIT_ARRAY_LENGTH. */
  maxHeaderFieldSpecs: number;
  /** Maximum alias namespaces (`@:P` labels) per document. AON_E_LIMIT_ARRAY_LENGTH. */
  maxAliasNamespaces: number;
}

/** Limits as passed by callers: any subset, plus the explicit opt-in needed to disable a limit with Infinity. */
export type DecodeLimitsInput = Partial<DecodeLimits> & {
  /** Must be `true` to set any limit to `Infinity` (doc 14 §3). Without it, a non-finite limit is a TypeError. */
  unsafeUnlimited?: boolean;
};

export const DEFAULT_LIMITS: Readonly<DecodeLimits> = Object.freeze({
  maxDocumentLength: 16 * 1024 * 1024,
  maxLineLength: 1024 * 1024,
  maxDepth: 64,
  maxArrayLength: 1_000_000,
  maxTotalValues: 10_000_000,
  maxStringLength: 1024 * 1024,
  maxExpandedLength: 64 * 1024 * 1024,
  maxKeyLength: 1024,
  maxDictEntries: 4096,
  maxHeaderFieldSpecs: 1024,
  maxAliasNamespaces: 64,
});

/**
 * Hard ceiling for `maxDepth` (decoder limits and the encoder option). Nesting is processed recursively, and this
 * keeps the call stack far from the engine's limit, so deep input fails with AON_E_LIMIT_DEPTH, never RangeError.
 */
export const MAX_DEPTH_CEILING = 1000;

export function checkMaxDepth(d: number): number {
  if (!Number.isInteger(d) || d < 1 || d > MAX_DEPTH_CEILING)
    throw new TypeError(`maxDepth must be an integer from 1 to ${MAX_DEPTH_CEILING}, got ${String(d)}`);
  return d;
}

export function resolveLimits(partial?: DecodeLimitsInput): DecodeLimits {
  const { unsafeUnlimited, ...given } = partial ?? {};
  const l: DecodeLimits = { ...DEFAULT_LIMITS, ...given };
  for (const [name, v] of Object.entries(l) as [keyof DecodeLimits, unknown][]) {
    if (typeof v !== "number" || Number.isNaN(v) || v < 0)
      throw new TypeError(`limits.${name} must be a non-negative number, got ${String(v)}`);
    if (v === Infinity && unsafeUnlimited !== true)
      throw new TypeError(`limits.${name} is Infinity; pass limits.unsafeUnlimited: true to disable a limit on purpose`);
  }
  checkMaxDepth(l.maxDepth);
  return l;
}
