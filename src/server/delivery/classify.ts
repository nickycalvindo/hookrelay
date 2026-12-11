import { computeBackoffMs } from "./backoff";

export const MAX_ATTEMPTS = 8;
const MAX_RETRY_AFTER_MS = 24 * 60 * 60 * 1000; // 24 hours
const DELTA_SECONDS_PATTERN = /^\d+$/;
const HAS_LETTERS_PATTERN = /[A-Za-z]/;

export type DeliveryOutcome =
  | {
      kind: "response";
      status: number;
      statusText?: string;
      retryAfter?: string | null;
    }
  | {
      kind: "network_error";
      message?: string;
    }
  | {
      kind: "timeout";
      timeoutMs?: number;
    }
  | {
      kind: "ssrf_blocked";
      reason: string;
    };

export interface ClassifyDeliveryInput {
  outcome: DeliveryOutcome;
  attemptCount: number;
  maxAttempts?: number;
  now?: () => number;
  rng?: () => number;
}

export type DeliveryClassification =
  | { action: "success" }
  | { action: "retry"; delayMs: number; reason: string }
  | { action: "dead"; reason: string };

export function parseRetryAfterMs(
  header: string | null | undefined,
  nowMs: number,
): number | null {
  if (!header) {
    return null;
  }

  const trimmed = header.trim();
  if (trimmed.length === 0) {
    return null;
  }

  if (DELTA_SECONDS_PATTERN.test(trimmed)) {
    const seconds = Number(trimmed);
    if (!Number.isSafeInteger(seconds) || seconds < 0) {
      return null;
    }
    return Math.min(seconds * 1000, MAX_RETRY_AFTER_MS);
  }

  if (!HAS_LETTERS_PATTERN.test(trimmed)) {
    return null;
  }

  const targetMs = Date.parse(trimmed);
  if (!Number.isFinite(targetMs)) {
    return null;
  }

  const deltaMs = Math.max(0, targetMs - nowMs);
  return Math.min(deltaMs, MAX_RETRY_AFTER_MS);
}

function formatStatus(status: number, statusText?: string): string {
  const cleanText = statusText?.trim();
  return cleanText ? `${status} ${cleanText}` : String(status);
}

function retryOrDead(
  reason: string,
  attemptCount: number,
  maxAttempts: number,
  delayMs: number,
): DeliveryClassification {
  if (attemptCount >= maxAttempts) {
    return {
      action: "dead",
      reason: `${reason} Exhausted max attempts (${maxAttempts}).`,
    };
  }
  return {
    action: "retry",
    delayMs,
    reason,
  };
}

export function classifyDelivery(
  input: ClassifyDeliveryInput,
): DeliveryClassification {
  const maxAttempts = input.maxAttempts ?? MAX_ATTEMPTS;
  const nowMs = (input.now ?? Date.now)();
  const { outcome, attemptCount } = input;

  if (outcome.kind === "ssrf_blocked") {
    return {
      action: "dead",
      reason: `Blocked by SSRF guard: ${outcome.reason}`,
    };
  }

  if (outcome.kind === "timeout") {
    const detail =
      outcome.timeoutMs !== undefined
        ? `Request timed out after ${outcome.timeoutMs}ms.`
        : "Request timed out.";
    const delayMs = computeBackoffMs(attemptCount, input.rng);
    return retryOrDead(detail, attemptCount, maxAttempts, delayMs);
  }

  if (outcome.kind === "network_error") {
    const detail = outcome.message?.trim()
      ? `Network error: ${outcome.message.trim()}.`
      : "Network error while contacting destination.";
    const delayMs = computeBackoffMs(attemptCount, input.rng);
    return retryOrDead(detail, attemptCount, maxAttempts, delayMs);
  }

  const { status, statusText, retryAfter } = outcome;
  const statusLabel = formatStatus(status, statusText);

  if (status >= 200 && status <= 299) {
    return { action: "success" };
  }

  if (status >= 300 && status <= 399) {
    return {
      action: "dead",
      reason: `Destination returned ${statusLabel}. Not retried: redirects are not followed.`,
    };
  }

  if (status === 429) {
    const parsedRetryAfter = parseRetryAfterMs(retryAfter, nowMs);
    const delayMs =
      parsedRetryAfter !== null
        ? parsedRetryAfter
        : computeBackoffMs(attemptCount, input.rng);
    return retryOrDead(
      `Destination returned ${statusLabel}.`,
      attemptCount,
      maxAttempts,
      delayMs,
    );
  }

  if (status === 408 || (status >= 500 && status <= 599)) {
    const delayMs = computeBackoffMs(attemptCount, input.rng);
    return retryOrDead(
      `Destination returned ${statusLabel}.`,
      attemptCount,
      maxAttempts,
      delayMs,
    );
  }

  if (status >= 400 && status <= 499) {
    return {
      action: "dead",
      reason: `Destination returned ${statusLabel}. Not retried: permanent 4xx.`,
    };
  }

  return {
    action: "dead",
    reason: `Destination returned unexpected HTTP status ${statusLabel}.`,
  };
}
