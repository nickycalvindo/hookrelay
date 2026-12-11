import { createHmac, timingSafeEqual } from "node:crypto";

export const DEFAULT_TOLERANCE_SECONDS = 300;
const SECRET_PREFIX = "whsec_";
const BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;
const INTEGER_PATTERN = /^\d+$/;

export type HeaderMap = Headers | Record<string, string | undefined>;

export type StandardWebhookHeaders = {
  "webhook-id": string;
  "webhook-timestamp": string;
  "webhook-signature": string;
};

export interface SignStandardWebhookInput {
  id: string;
  body: Uint8Array;
  secret: string;
  timestamp?: number;
  now?: () => number;
}

export interface VerifyStandardWebhookInput {
  headers: HeaderMap;
  body: Uint8Array;
  secret: string;
  toleranceSeconds?: number;
  now?: () => number;
}

export interface SignatureCheckResult {
  valid: boolean;
  reason?: string;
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

function decodeStrictBase64(value: string): Buffer | null {
  if (value.length === 0 || value.length % 4 !== 0 || !BASE64_PATTERN.test(value)) {
    return null;
  }
  const decoded = Buffer.from(value, "base64");
  if (decoded.length === 0 || decoded.toString("base64") !== value) {
    return null;
  }
  return decoded;
}

function decodeSecret(secret: string): Buffer | null {
  const raw = secret.startsWith(SECRET_PREFIX)
    ? secret.slice(SECRET_PREFIX.length)
    : secret;
  return decodeStrictBase64(raw);
}

function computeDigest(
  id: string,
  timestamp: string,
  body: Uint8Array,
  keyBytes: Buffer,
): Buffer {
  const hmac = createHmac("sha256", keyBytes);
  hmac.update(`${id}.${timestamp}.`, "utf8");
  hmac.update(body);
  return hmac.digest();
}

function safeEqualBuffers(a: Buffer, b: Buffer): boolean {
  if (a.length !== b.length) {
    return false;
  }
  return timingSafeEqual(a, b);
}

export function signStandardWebhook(
  input: SignStandardWebhookInput,
): StandardWebhookHeaders {
  if (input.id.length === 0) {
    throw new Error("Standard Webhooks id must be non-empty");
  }

  const keyBytes = decodeSecret(input.secret);
  if (!keyBytes) {
    throw new Error("Standard Webhooks secret must be valid base64 (with optional whsec_ prefix)");
  }

  const timestampSeconds =
    input.timestamp !== undefined
      ? Math.floor(input.timestamp)
      : Math.floor((input.now ?? Date.now)() / 1000);

  if (!Number.isSafeInteger(timestampSeconds) || timestampSeconds < 0) {
    throw new Error("Standard Webhooks timestamp must be a non-negative integer");
  }

  const timestampStr = String(timestampSeconds);
  const digest = computeDigest(input.id, timestampStr, input.body, keyBytes);

  return {
    "webhook-id": input.id,
    "webhook-timestamp": timestampStr,
    "webhook-signature": `v1,${digest.toString("base64")}`,
  };
}

export function verifyStandardWebhook(
  input: VerifyStandardWebhookInput,
): SignatureCheckResult {
  const webhookId = getHeader(input.headers, "webhook-id");
  const webhookTimestamp = getHeader(input.headers, "webhook-timestamp");
  const webhookSignature = getHeader(input.headers, "webhook-signature");

  if (!webhookId || !webhookTimestamp || !webhookSignature) {
    return { valid: false, reason: "Missing required Standard Webhooks headers" };
  }

  if (!INTEGER_PATTERN.test(webhookTimestamp)) {
    return { valid: false, reason: "Malformed webhook-timestamp header" };
  }

  const timestampSeconds = Number(webhookTimestamp);
  if (!Number.isSafeInteger(timestampSeconds)) {
    return { valid: false, reason: "Malformed webhook-timestamp header" };
  }

  const tolerance = input.toleranceSeconds ?? DEFAULT_TOLERANCE_SECONDS;
  const nowSeconds = Math.floor((input.now ?? Date.now)() / 1000);
  if (Math.abs(nowSeconds - timestampSeconds) > tolerance) {
    return { valid: false, reason: "Webhook timestamp outside tolerance window" };
  }

  const keyBytes = decodeSecret(input.secret);
  if (!keyBytes) {
    return { valid: false, reason: "Invalid signing secret" };
  }

  const expectedDigest = computeDigest(
    webhookId,
    webhookTimestamp,
    input.body,
    keyBytes,
  );

  const tokens = webhookSignature.trim().split(/\s+/);
  let sawV1 = false;

  for (const token of tokens) {
    const commaIndex = token.indexOf(",");
    if (commaIndex === -1) {
      continue;
    }

    const version = token.slice(0, commaIndex);
    const sigBase64 = token.slice(commaIndex + 1);
    if (version !== "v1" || sigBase64.length === 0) {
      continue;
    }

    sawV1 = true;
    const providedDigest = decodeStrictBase64(sigBase64);
    if (!providedDigest) {
      continue;
    }

    if (safeEqualBuffers(providedDigest, expectedDigest)) {
      return { valid: true };
    }
  }

  if (!sawV1) {
    return { valid: false, reason: "No v1 signature present in webhook-signature header" };
  }

  return { valid: false, reason: "Signature mismatch" };
}
