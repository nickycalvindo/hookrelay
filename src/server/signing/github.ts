import { createHmac, timingSafeEqual } from "node:crypto";
import type { HeaderMap, SignatureCheckResult } from "./standard-webhooks";

const GITHUB_PREFIX = "sha256=";
const HEX_PATTERN = /^[0-9a-fA-F]+$/;

export interface VerifyGithubWebhookInput {
  headers: HeaderMap;
  body: Uint8Array;
  secret: string;
}

function getHeader(headers: HeaderMap, name: string): string | undefined {
  if (headers instanceof Headers) {
    return headers.get(name) ?? undefined;
  }

  const direct = headers[name];
  if (direct !== undefined) {
    return direct;
  }

  const target = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === target) {
      return value;
    }
  }
  return undefined;
}

function safeEqualBuffers(a: Buffer, b: Buffer): boolean {
  if (a.length !== b.length) {
    return false;
  }
  return timingSafeEqual(a, b);
}

export function verifyGithubWebhook(
  input: VerifyGithubWebhookInput,
): SignatureCheckResult {
  if (input.secret.length === 0) {
    return { valid: false, reason: "Invalid signing secret" };
  }

  const signatureHeader = getHeader(input.headers, "x-hub-signature-256");
  if (!signatureHeader) {
    return { valid: false, reason: "Missing x-hub-signature-256 header" };
  }

  if (!signatureHeader.startsWith(GITHUB_PREFIX)) {
    return { valid: false, reason: "Missing sha256= prefix" };
  }

  const hex = signatureHeader.slice(GITHUB_PREFIX.length);
  if (hex.length === 0 || hex.length % 2 !== 0 || !HEX_PATTERN.test(hex)) {
    return { valid: false, reason: "Malformed hex digest" };
  }

  const providedDigest = Buffer.from(hex, "hex");
  const expectedDigest = createHmac("sha256", input.secret)
    .update(input.body)
    .digest();

  if (!safeEqualBuffers(providedDigest, expectedDigest)) {
    return { valid: false, reason: "Signature mismatch" };
  }

  return { valid: true };
}
