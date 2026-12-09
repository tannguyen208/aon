// Internal helpers that must match a built-in exactly.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { isoFromMs } from "../src/shared/text.ts";

const ref = (ms: number, withMs: boolean) => {
  const s = new Date(ms).toISOString();
  return withMs ? s : s.replace(/\.\d{3}Z$/, "Z");
};

describe("isoFromMs ≡ Date#toISOString", () => {
  it("random instants (incl. negative years and 5-digit years), both forms", () =>
    fc.assert(
      fc.property(fc.integer({ min: -8.64e15, max: 8.64e15 }), fc.boolean(), (ms, withMs) => isoFromMs(ms, withMs) === ref(ms, withMs)),
      { numRuns: 20000 },
    ));
  it("consecutive steps across day, month, year and leap-day boundaries", () => {
    for (const start of [Date.UTC(2024, 1, 28, 23, 59), Date.UTC(1999, 11, 31, 23, 58), -1, 0, Date.UTC(-1, 0, 1)])
      for (let i = 0; i < 500; i++)
        for (const withMs of [true, false]) expect(isoFromMs(start + i * 997, withMs)).toBe(ref(start + i * 997, withMs));
  });
  it("edge inputs keep the original behavior", () => {
    expect(isoFromMs(-0, true)).toBe(ref(-0, true));
    expect(isoFromMs(1.5, true)).toBe(ref(1.5, true));
    expect(() => isoFromMs(8.64e15 + 1, true)).toThrow(RangeError);
    expect(() => isoFromMs(NaN, false)).toThrow(RangeError);
  });
});
