/** Decoder resource limits (doc 14 §3). Every limit is checked before the corresponding allocation. */
export interface DecodeLimits {
  /** Maximum document size in UTF-16 code units (≈ characters). */
  maxDocumentLength: number;
  maxLineLength: number;
  /** Maximum nesting depth (indentation levels and JSON nesting). */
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
}

export const DEFAULT_LIMITS: Readonly<DecodeLimits> = Object.freeze({
  maxDocumentLength: 16 * 1024 * 1024,
  maxLineLength: 1024 * 1024,
  maxDepth: 64,
  maxArrayLength: 1_000_000,
  maxTotalValues: 10_000_000,
  maxStringLength: 1024 * 1024,
  maxExpandedLength: 64 * 1024 * 1024,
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

export function resolveLimits(partial?: Partial<DecodeLimits>): DecodeLimits {
  const l = { ...DEFAULT_LIMITS, ...partial };
  checkMaxDepth(l.maxDepth);
  return l;
}
