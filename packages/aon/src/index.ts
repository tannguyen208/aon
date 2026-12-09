/**
 * AON — Adaptive Object Notation (format 0.1, library alpha).
 * Token-efficient, lossless, reference-aware text serialization for AI systems.
 *
 * @example
 * import { encode, decode } from "@aon-format/aon";
 * const text = encode({ users: [{ id: 1, name: "An" }, { id: 2, name: "Binh" }] });
 * const back = decode(text); // deep-equal to the input, key order included
 */
import { AONError } from "./errors.ts";
import { decode } from "./decode/decode.ts";
import type { DecodeOptions, ValidationResult } from "./types.ts";

export { encode, encodeContext } from "./encode/encode.ts";
export { decode, decodeContext } from "./decode/decode.ts";
export { createRegistry, verifyRegistry } from "./registry.ts";
export { AONError, type AONErrorCode } from "./errors.ts";
export { DEFAULT_LIMITS, MAX_DEPTH_CEILING, type DecodeLimits, type DecodeLimitsInput } from "./limits.ts";
export type {
  AONObject,
  AONValue,
  ContextDecodeOptions,
  ContextEncodeOptions,
  ContextEncodeResult,
  DecodeOptions,
  EncodeOptions,
  RegistrySnapshot,
  Scope,
  ValidationResult,
} from "./types.ts";

/** Format version written and read by this library. */
export const FORMAT_VERSION = "0.1";

/** Checks a self-contained document without returning its value. Never throws for invalid input. */
export function validate(text: string, options: DecodeOptions = {}): ValidationResult {
  try {
    decode(text, options);
    return { ok: true };
  } catch (e) {
    if (e instanceof AONError) return { ok: false, error: e };
    throw e;
  }
}
