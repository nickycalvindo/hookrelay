import type { PrismaClient } from "@/generated/prisma/client";
import {
  type HostLookupFn,
  validateDestinationUrl,
} from "@/server/destinations/url-guard";
import { signStandardWebhook } from "@/server/signing";
import {
  classifyDelivery,
  type DeliveryOutcome,
  MAX_ATTEMPTS,
} from "./classify";
import {
  recordAttemptTransition,
  type TransitionResult,
} from "./transitions";

export const DEFAULT_DISPATCH_TIMEOUT_MS = 10_000;
export const MAX_RESPONSE_BODY_BYTES = 2 * 1024; // 2 KiB

export interface DispatchOptions {
  timeoutMs?: number;
  maxAttempts?: number;
  allowPrivateDestinations?: boolean;
  lookup?: HostLookupFn;
  now?: () => number;
  rng?: () => number;
}

async function readBoundedResponseText(
  response: Response,
  maxBytes: number,
): Promise<string | null> {
  if (!response.body) {
    return null;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (totalBytes < maxBytes) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      if (!value || value.byteLength === 0) {
        continue;
      }

      const remaining = maxBytes - totalBytes;
      if (value.byteLength > remaining) {
        chunks.push(value.subarray(0, remaining));
        totalBytes += remaining;
        await reader.cancel();
        break;
      }

      chunks.push(value);
      totalBytes += value.byteLength;
    }
  } catch {
    // Ignore stream cancellation / truncation errors after capturing partial body.
  } finally {
    reader.releaseLock();
  }

  if (totalBytes === 0) {
    return null;
  }

  const combined = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder("utf-8", { fatal: false }).decode(combined);
}

function isTimeoutError(err: unknown): boolean {
  if (!(err instanceof Error)) {
    return false;
  }
  return err.name === "TimeoutError" || err.name === "AbortError";
}

function extractErrorMessage(err: unknown): string {
  if (err instanceof Error) {
    const cause =
      "cause" in err && err.cause instanceof Error
        ? `: ${err.cause.message}`
        : "";
    return `${err.message}${cause}`;
  }
  return String(err);
}

export async function dispatchDelivery(
  db: PrismaClient,
  deliveryId: string,
  options: DispatchOptions = {},
): Promise<TransitionResult | null> {
  const delivery = await db.delivery.findUnique({
    where: { id: deliveryId },
    include: {
      event: true,
      destination: true,
    },
  });

  if (!delivery || delivery.status !== "PENDING") {
    return null;
  }

  const nowFn = options.now ?? Date.now;
  const timeoutMs = options.timeoutMs ?? DEFAULT_DISPATCH_TIMEOUT_MS;
  const maxAttempts = options.maxAttempts ?? MAX_ATTEMPTS;
  const allowPrivateDestinations =
    options.allowPrivateDestinations ??
    process.env["ALLOW_PRIVATE_DESTINATIONS"] === "true";
  const attemptNumber = delivery.attemptCount + 1;
  const startedAt = new Date(nowFn());
  const startPerf = performance.now();

  const urlCheck = await validateDestinationUrl(delivery.destination.url, {
    allowPrivateDestinations,
    lookup: options.lookup,
  });

  if (!urlCheck.ok) {
    const durationMs = Math.max(0, Math.round(performance.now() - startPerf));
    const classification = classifyDelivery({
      outcome: { kind: "ssrf_blocked", reason: urlCheck.reason },
      attemptCount: attemptNumber,
      maxAttempts,
      now: nowFn,
      rng: options.rng,
    });

    return recordAttemptTransition({
      db,
      deliveryId: delivery.id,
      attempt: {
        number: attemptNumber,
        startedAt,
        durationMs,
        responseStatus: null,
        responseBody: null,
        error: `ssrf-blocked: ${urlCheck.reason}`,
      },
      classification,
      now: new Date(nowFn()),
    });
  }

  const rawBody = Uint8Array.from(delivery.event.body);

  const signedHeaders = signStandardWebhook({
    id: delivery.id,
    body: rawBody,
    secret: delivery.destination.signingSecret,
    now: nowFn,
  });

  const headers: Record<string, string> = {
    "content-type": delivery.event.contentType ?? "application/octet-stream",
    "user-agent": "hookrelay/1.0",
    ...signedHeaders,
  };

  let outcome: DeliveryOutcome;
  let responseStatus: number | null = null;
  let responseBody: string | null = null;
  let attemptError: string | null = null;

  try {
    const response = await fetch(delivery.destination.url, {
      method: "POST",
      headers,
      body: rawBody,
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs),
    });

    responseStatus = response.status;
    responseBody = await readBoundedResponseText(
      response,
      MAX_RESPONSE_BODY_BYTES,
    );

    outcome = {
      kind: "response",
      status: response.status,
      statusText: response.statusText,
      retryAfter: response.headers.get("retry-after"),
    };
  } catch (err: unknown) {
    if (isTimeoutError(err)) {
      attemptError = `timeout after ${timeoutMs}ms`;
      outcome = { kind: "timeout", timeoutMs };
    } else {
      const msg = extractErrorMessage(err);
      attemptError = msg;
      outcome = { kind: "network_error", message: msg };
    }
  }

  const durationMs = Math.max(0, Math.round(performance.now() - startPerf));
  const classification = classifyDelivery({
    outcome,
    attemptCount: attemptNumber,
    maxAttempts,
    now: nowFn,
    rng: options.rng,
  });

  return recordAttemptTransition({
    db,
    deliveryId: delivery.id,
    attempt: {
      number: attemptNumber,
      startedAt,
      durationMs,
      responseStatus,
      responseBody,
      error: attemptError,
    },
    classification,
    now: new Date(nowFn()),
  });
}
