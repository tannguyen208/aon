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
}

export const DEFAULT_LIMITS: Readonly<DecodeLimits> = Object.freeze({
  maxDocumentLength: 16 * 1024 * 1024,
  maxLineLength: 1024 * 1024,
  maxDepth: 64,
  maxArrayLength: 1_000_000,
  maxTotalValues: 10_000_000,
  maxStringLength: 1024 * 1024,
});

export function resolveLimits(partial?: Partial<DecodeLimits>): DecodeLimits {
  return { ...DEFAULT_LIMITS, ...partial };
}
