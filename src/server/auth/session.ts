import {
  createHmac,
  randomBytes,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";
import { z } from "zod";

export const SESSION_COOKIE_NAME = "hookrelay_session";
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

const SCRYPT_PREFIX = "scrypt";
const SCRYPT_SALT_BYTES = 16;
const SCRYPT_KEY_BYTES = 64;
const MIN_SECRET_LENGTH = 32;
const HEX_PATTERN = /^[0-9a-fA-F]+$/;

const sessionPayloadSchema = z.object({
  sub: z.literal("admin"),
  iat: z.number().int().nonnegative(),
  exp: z.number().int().positive(),
});

export type SessionPayload = z.infer<typeof sessionPayloadSchema>;

export type SessionVerifyResult =
  | { valid: true; payload: SessionPayload }
  | { valid: false; reason: string };

export interface SessionTokenOptions {
  now?: () => number;
  ttlSeconds?: number;
}

export interface SessionCookieOptions {
  httpOnly: true;
  sameSite: "lax";
  secure: boolean;
  path: "/";
  maxAge: number;
}

function safeEqualBuffers(a: Buffer, b: Buffer): boolean {
  if (a.length !== b.length) {
    return false;
  }
  return timingSafeEqual(a, b);
}

export function hashPassword(password: string): string {
  if (password.length === 0) {
    throw new Error("Password must be non-empty");
  }
  const salt = randomBytes(SCRYPT_SALT_BYTES);
  const derived = scryptSync(password, salt, SCRYPT_KEY_BYTES);
  return `${SCRYPT_PREFIX}$${salt.toString("hex")}$${derived.toString("hex")}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (password.length === 0 || storedHash.length === 0) {
    return false;
  }

  const parts = storedHash.split("$");
  if (parts.length !== 3 || parts[0] !== SCRYPT_PREFIX) {
    return false;
  }

  const saltHex = parts[1];
  const hashHex = parts[2];
  if (
    !saltHex ||
    !hashHex ||
    saltHex.length % 2 !== 0 ||
    hashHex.length % 2 !== 0 ||
    !HEX_PATTERN.test(saltHex) ||
    !HEX_PATTERN.test(hashHex)
  ) {
    return false;
  }

  const salt = Buffer.from(saltHex, "hex");
  const expected = Buffer.from(hashHex, "hex");
  if (salt.length === 0 || expected.length === 0) {
    return false;
  }

  const derived = scryptSync(password, salt, expected.length);
  return safeEqualBuffers(derived, expected);
}

function signPayload(payloadB64: string, secret: string): Buffer {
  return createHmac("sha256", secret).update(payloadB64, "utf8").digest();
}

export function createSessionToken(
  secret: string,
  options: SessionTokenOptions = {},
): string {
  if (secret.length < MIN_SECRET_LENGTH) {
    throw new Error(
      `SESSION_SECRET must be at least ${MIN_SECRET_LENGTH} characters`,
    );
  }

  const nowSeconds = Math.floor((options.now ?? Date.now)() / 1000);
  const ttlSeconds = options.ttlSeconds ?? SESSION_TTL_SECONDS;
  if (!Number.isInteger(ttlSeconds) || ttlSeconds <= 0) {
    throw new RangeError("ttlSeconds must be a positive integer");
  }

  const payload: SessionPayload = {
    sub: "admin",
    iat: nowSeconds,
    exp: nowSeconds + ttlSeconds,
  };

  const payloadB64 = Buffer.from(JSON.stringify(payload), "utf8").toString(
    "base64url",
  );
  const signatureB64 = signPayload(payloadB64, secret).toString("base64url");
  return `${payloadB64}.${signatureB64}`;
}

export function verifySessionToken(
  token: string | undefined | null,
  secret: string,
  options: { now?: () => number } = {},
): SessionVerifyResult {
  if (!token || secret.length < MIN_SECRET_LENGTH) {
    return { valid: false, reason: "Missing session token or secret" };
  }

  const dotIndex = token.indexOf(".");
  if (
    dotIndex <= 0 ||
    dotIndex === token.length - 1 ||
    token.indexOf(".", dotIndex + 1) !== -1
  ) {
    return { valid: false, reason: "Malformed session token" };
  }

  const payloadB64 = token.slice(0, dotIndex);
  const sigB64 = token.slice(dotIndex + 1);

  const providedSig = Buffer.from(sigB64, "base64url");
  if (
    providedSig.length === 0 ||
    providedSig.toString("base64url") !== sigB64
  ) {
    return { valid: false, reason: "Malformed session signature" };
  }

  const expectedSig = signPayload(payloadB64, secret);
  if (!safeEqualBuffers(providedSig, expectedSig)) {
    return { valid: false, reason: "Invalid session signature" };
  }

  let parsedJson: unknown;
  try {
    const rawJson = Buffer.from(payloadB64, "base64url").toString("utf8");
    parsedJson = JSON.parse(rawJson);
  } catch {
    return { valid: false, reason: "Malformed session payload" };
  }

  const parsedPayload = sessionPayloadSchema.safeParse(parsedJson);
  if (!parsedPayload.success) {
    return { valid: false, reason: "Invalid session payload structure" };
  }

  const payload = parsedPayload.data;
  if (payload.exp <= payload.iat) {
    return { valid: false, reason: "Invalid session lifetime" };
  }

  const nowSeconds = Math.floor((options.now ?? Date.now)() / 1000);
  if (nowSeconds >= payload.exp) {
    return { valid: false, reason: "Session expired" };
  }

  return { valid: true, payload };
}

export function getSessionCookieOptions(
  isProduction: boolean,
  maxAgeSeconds: number = SESSION_TTL_SECONDS,
): SessionCookieOptions {
  return {
    httpOnly: true,
    sameSite: "lax",
    secure: isProduction,
    path: "/",
    maxAge: maxAgeSeconds,
  };
}

export function getClearSessionCookieOptions(
  isProduction: boolean,
): SessionCookieOptions {
  return getSessionCookieOptions(isProduction, 0);
}

export function sanitizeRedirectPath(raw: string | undefined | null): string {
  if (!raw) {
    return "/";
  }
  // Only permit same-origin relative paths starting with a single "/"
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\")) {
    return "/";
  }
  return raw;
}
