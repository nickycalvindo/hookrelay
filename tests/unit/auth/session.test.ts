import { describe, expect, it } from "vitest";
import {
  createSessionToken,
  getClearSessionCookieOptions,
  getSessionCookieOptions,
  hashPassword,
  sanitizeRedirectPath,
  verifyPassword,
  verifySessionToken,
} from "@/server/auth/session";

const SECRET_A = "a".repeat(48);
const SECRET_B = "b".repeat(48);
const FIXED_NOW_MS = 1_700_000_000_000;

describe("session token signing and verification", () => {
  it("U24: valid cookie verifies; tampered, wrong-secret, malformed, and expired cookies are rejected", () => {
    const token = createSessionToken(SECRET_A, {
      now: () => FIXED_NOW_MS,
      ttlSeconds: 3600,
    });

    // Valid right after creation and 1 second before expiry
    expect(
      verifySessionToken(token, SECRET_A, { now: () => FIXED_NOW_MS }).valid,
    ).toBe(true);
    expect(
      verifySessionToken(token, SECRET_A, {
        now: () => FIXED_NOW_MS + 3599 * 1000,
      }).valid,
    ).toBe(true);

    // Expired at exact exp boundary and after
    expect(
      verifySessionToken(token, SECRET_A, {
        now: () => FIXED_NOW_MS + 3600 * 1000,
      }).valid,
    ).toBe(false);
    expect(
      verifySessionToken(token, SECRET_A, {
        now: () => FIXED_NOW_MS + 7200 * 1000,
      }).valid,
    ).toBe(false);

    // Tampered payload
    const [payloadB64, sigB64] = token.split(".");
    const tamperedPayload = Buffer.from(
      JSON.stringify({ sub: "admin", iat: 1_700_000_000, exp: 9_999_999_999 }),
      "utf8",
    ).toString("base64url");
    expect(
      verifySessionToken(`${tamperedPayload}.${sigB64}`, SECRET_A, {
        now: () => FIXED_NOW_MS,
      }).valid,
    ).toBe(false);

    // Tampered signature (same length)
    const flippedFirstChar = sigB64![0] === "A" ? "B" : "A";
    const tamperedSig = `${flippedFirstChar}${sigB64!.slice(1)}`;
    expect(
      verifySessionToken(`${payloadB64}.${tamperedSig}`, SECRET_A, {
        now: () => FIXED_NOW_MS,
      }).valid,
    ).toBe(false);

    // Different signature length (guards timingSafeEqual without throwing)
    expect(
      verifySessionToken(`${payloadB64}.short`, SECRET_A, {
        now: () => FIXED_NOW_MS,
      }).valid,
    ).toBe(false);

    // Wrong signing secret
    expect(
      verifySessionToken(token, SECRET_B, { now: () => FIXED_NOW_MS }).valid,
    ).toBe(false);

    // Missing / malformed tokens never throw
    for (const bad of [
      undefined,
      null,
      "",
      "no-dot",
      ".leading-dot",
      "trailing-dot.",
      "a.b.c",
    ]) {
      expect(
        verifySessionToken(bad, SECRET_A, { now: () => FIXED_NOW_MS }).valid,
      ).toBe(false);
    }
  });

  it("hashes and verifies admin passwords with scrypt and timingSafeEqual", () => {
    const hash = hashPassword("correct-horse-battery-staple");
    expect(hash).toMatch(/^scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}$/);

    expect(verifyPassword("correct-horse-battery-staple", hash)).toBe(true);
    expect(verifyPassword("wrong-password", hash)).toBe(false);
    expect(verifyPassword("", hash)).toBe(false);
    expect(verifyPassword("anything", "not-a-valid-hash")).toBe(false);
    expect(verifyPassword("anything", "scrypt$zzzz$1234")).toBe(false);
  });

  it("sets HttpOnly, SameSite=Lax, and Secure in production on cookie options", () => {
    expect(getSessionCookieOptions(true)).toMatchObject({
      httpOnly: true,
      sameSite: "lax",
      secure: true,
      path: "/",
    });
    expect(getSessionCookieOptions(false)).toMatchObject({
      httpOnly: true,
      sameSite: "lax",
      secure: false,
      path: "/",
    });
    expect(getClearSessionCookieOptions(true).maxAge).toBe(0);
  });

  it("sanitizes redirect paths to prevent open redirects", () => {
    expect(sanitizeRedirectPath("/")).toBe("/");
    expect(sanitizeRedirectPath("/sources")).toBe("/sources");
    expect(sanitizeRedirectPath("/events/123?tab=body")).toBe(
      "/events/123?tab=body",
    );
    expect(sanitizeRedirectPath("https://evil.example/phish")).toBe("/");
    expect(sanitizeRedirectPath("//evil.example/phish")).toBe("/");
    expect(sanitizeRedirectPath("/\\evil.example")).toBe("/");
    expect(sanitizeRedirectPath(undefined)).toBe("/");
  });
});
