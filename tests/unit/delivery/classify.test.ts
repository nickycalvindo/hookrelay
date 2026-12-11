import { describe, expect, it } from "vitest";
import {
  classifyDelivery,
  MAX_ATTEMPTS,
  parseRetryAfterMs,
} from "@/server/delivery/classify";

const FIXED_NOW_MS = Date.UTC(2026, 11, 11, 8, 0, 0);
const FIXED_CLOCK = () => FIXED_NOW_MS;
const MAX_RNG = () => 1;

describe("delivery response classification", () => {
  it("U12: classifies 2xx responses as success", () => {
    for (const status of [200, 201, 202, 204, 299]) {
      const result = classifyDelivery({
        outcome: { kind: "response", status },
        attemptCount: 1,
        now: FIXED_CLOCK,
        rng: MAX_RNG,
      });
      expect(result).toEqual({ action: "success" });
    }
  });

  it("U13: classifies 500, 502, 503, and 408 as retry with backoff", () => {
    for (const status of [500, 502, 503, 408]) {
      const result = classifyDelivery({
        outcome: { kind: "response", status },
        attemptCount: 2,
        now: FIXED_CLOCK,
        rng: MAX_RNG,
      });
      expect(result.action).toBe("retry");
      if (result.action === "retry") {
        expect(result.delayMs).toBe(10_000);
      }
    }
  });

  it("U14: 429 honors Retry-After delta-seconds and HTTP-date, falling back to backoff when invalid", () => {
    const deltaSeconds = classifyDelivery({
      outcome: { kind: "response", status: 429, retryAfter: "120" },
      attemptCount: 1,
      now: FIXED_CLOCK,
      rng: MAX_RNG,
    });
    expect(deltaSeconds).toMatchObject({
      action: "retry",
      delayMs: 120_000,
    });

    const httpDate = new Date(FIXED_NOW_MS + 90_000).toUTCString();
    const dateResult = classifyDelivery({
      outcome: { kind: "response", status: 429, retryAfter: httpDate },
      attemptCount: 1,
      now: FIXED_CLOCK,
      rng: MAX_RNG,
    });
    expect(dateResult).toMatchObject({
      action: "retry",
      delayMs: 90_000,
    });

    const pastHttpDate = new Date(FIXED_NOW_MS - 30_000).toUTCString();
    expect(parseRetryAfterMs(pastHttpDate, FIXED_NOW_MS)).toBe(0);

    for (const invalidHeader of [
      "not-a-valid-header",
      "-10",
      "12.5",
      "",
      null,
      undefined,
    ]) {
      const fallback = classifyDelivery({
        outcome: { kind: "response", status: 429, retryAfter: invalidHeader },
        attemptCount: 1,
        now: FIXED_CLOCK,
        rng: MAX_RNG,
      });
      expect(fallback).toMatchObject({
        action: "retry",
        delayMs: 5_000,
      });
    }
  });

  it("U15: classifies permanent 4xx (400, 401, 404, 410) and 3xx redirects as dead", () => {
    for (const status of [400, 401, 404, 410]) {
      const result = classifyDelivery({
        outcome: { kind: "response", status, statusText: "Client Error" },
        attemptCount: 1,
        now: FIXED_CLOCK,
        rng: MAX_RNG,
      });
      expect(result.action).toBe("dead");
      if (result.action === "dead") {
        expect(result.reason).toContain("permanent 4xx");
      }
    }

    for (const status of [301, 302, 307, 308]) {
      const result = classifyDelivery({
        outcome: { kind: "response", status },
        attemptCount: 1,
        now: FIXED_CLOCK,
        rng: MAX_RNG,
      });
      expect(result.action).toBe("dead");
      if (result.action === "dead") {
        expect(result.reason).toContain("redirects are not followed");
      }
    }
  });

  it("U16: classifies network error and timeout as retry", () => {
    const netResult = classifyDelivery({
      outcome: { kind: "network_error", message: "ECONNREFUSED" },
      attemptCount: 1,
      now: FIXED_CLOCK,
      rng: MAX_RNG,
    });
    expect(netResult).toMatchObject({
      action: "retry",
      delayMs: 5_000,
    });

    const timeoutResult = classifyDelivery({
      outcome: { kind: "timeout", timeoutMs: 10_000 },
      attemptCount: 1,
      now: FIXED_CLOCK,
      rng: MAX_RNG,
    });
    expect(timeoutResult).toMatchObject({
      action: "retry",
      delayMs: 5_000,
    });
  });

  it("U17: retryable outcomes at attemptCount = maxAttempts become dead", () => {
    const retryableOutcomes = [
      { kind: "response" as const, status: 500 },
      { kind: "response" as const, status: 408 },
      { kind: "response" as const, status: 429, retryAfter: "60" },
      { kind: "network_error" as const, message: "ECONNRESET" },
      { kind: "timeout" as const, timeoutMs: 10_000 },
    ];

    for (const outcome of retryableOutcomes) {
      const result = classifyDelivery({
        outcome,
        attemptCount: MAX_ATTEMPTS,
        now: FIXED_CLOCK,
        rng: MAX_RNG,
      });
      expect(result.action).toBe("dead");
      if (result.action === "dead") {
        expect(result.reason).toContain(`max attempts (${MAX_ATTEMPTS})`);
      }
    }
  });
});
