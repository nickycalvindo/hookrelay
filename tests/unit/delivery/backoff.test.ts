import { describe, expect, it } from "vitest";
import {
  backoffCapMs,
  BASE_BACKOFF_MS,
  computeBackoffMs,
  MAX_BACKOFF_MS,
} from "@/server/delivery/backoff";

describe("delivery backoff", () => {
  it("U10: delay always falls in [0, cap_n] across 1,000 RNG samples", () => {
    for (const attempt of [1, 2, 5, 8, 12]) {
      const cap = backoffCapMs(attempt);
      for (let i = 0; i < 1000; i++) {
        const delay = computeBackoffMs(attempt);
        expect(delay).toBeGreaterThanOrEqual(0);
        expect(delay).toBeLessThanOrEqual(cap);
        expect(Number.isInteger(delay)).toBe(true);
      }
    }
  });

  it("U11: rng = () => 1 produces exact exponential sequence capped at 1h", () => {
    const expected = [
      5_000,
      10_000,
      20_000,
      40_000,
      80_000,
      160_000,
      320_000,
      640_000,
      1_280_000,
      2_560_000,
      MAX_BACKOFF_MS,
      MAX_BACKOFF_MS,
    ];

    const actual = expected.map((_, idx) =>
      computeBackoffMs(idx + 1, () => 1),
    );
    expect(actual).toEqual(expected);
    expect(computeBackoffMs(1, () => 0)).toBe(0);
    expect(backoffCapMs(1)).toBe(BASE_BACKOFF_MS);
  });

  it("rejects non-positive or non-integer attempt numbers", () => {
    expect(() => backoffCapMs(0)).toThrow(RangeError);
    expect(() => backoffCapMs(-3)).toThrow(RangeError);
    expect(() => backoffCapMs(1.5)).toThrow(RangeError);
  });
});
