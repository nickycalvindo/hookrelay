import { z } from "zod";
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { type HeaderMap, verifyByScheme } from "@/server/signing";

export const MAX_INGEST_BODY_BYTES = 256 * 1024; // 256 KiB

const ALLOWED_HEADERS = new Set([
  "content-type",
  "content-length",
  "user-agent",
  "webhook-id",
  "webhook-timestamp",
  "webhook-signature",
  "x-github-delivery",
  "x-github-event",
  "x-github-hook-id",
  "x-github-hook-installation-target-id",
  "x-github-hook-installation-target-type",
  "x-hub-signature",
  "x-hub-signature-256",
  "x-request-id",
  "idempotency-key",
]);

const slugSchema = z
  .string()
  .trim()
  .min(1)
  .max(128);

export interface IngestEventInput {
  db: PrismaClient;
  slug: string;
  headers: HeaderMap;
  body: Uint8Array;
  now?: () => number;
}

export type IngestEventResult =
  | { status: "not_found" }
  | { status: "payload_too_large" }
  | { status: "unauthorized"; eventId: string; reason?: string }
  | { status: "duplicate"; eventId: string | null }
  | {
      status: "accepted";
      eventId: string;
      deliveryCount: number;
      verification: "VERIFIED" | "SKIPPED";
    };

export function extractAllowedHeaders(
  headers: HeaderMap,
): Record<string, string> {
  const result: Record<string, string> = {};

  if (headers instanceof Headers) {
    headers.forEach((value, key) => {
      const normalized = key.toLowerCase();
      if (ALLOWED_HEADERS.has(normalized)) {
        result[normalized] = value;
      }
    });
    return result;
  }

  for (const [key, value] of Object.entries(headers)) {
    if (value === undefined) {
      continue;
    }
    const normalized = key.toLowerCase();
    if (ALLOWED_HEADERS.has(normalized)) {
      result[normalized] = value;
    }
  }
  return result;
}

function extractExternalId(
  scheme: "STANDARD_WEBHOOKS" | "GITHUB" | "NONE",
  headers: Record<string, string>,
): string | null {
  const raw =
    scheme === "GITHUB"
      ? (headers["x-github-delivery"] ?? headers["webhook-id"])
      : (headers["webhook-id"] ?? headers["x-github-delivery"]);

  const trimmed = raw?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : null;
}

function isUniqueConstraintError(err: unknown): boolean {
  return (
    err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002"
  );
}

export async function ingestEvent(
  input: IngestEventInput,
): Promise<IngestEventResult> {
  if (input.body.byteLength > MAX_INGEST_BODY_BYTES) {
    return { status: "payload_too_large" };
  }

  const parsedSlug = slugSchema.safeParse(input.slug);
  if (!parsedSlug.success) {
    return { status: "not_found" };
  }

  const source = await input.db.source.findUnique({
    where: { slug: parsedSlug.data },
    select: {
      id: true,
      scheme: true,
      signingSecret: true,
    },
  });

  if (!source) {
    return { status: "not_found" };
  }

  const allowedHeaders = extractAllowedHeaders(input.headers);
  const contentType = allowedHeaders["content-type"] ?? null;
  const rawBody = Uint8Array.from(input.body);

  const verification = verifyByScheme({
    scheme: source.scheme,
    headers: allowedHeaders,
    body: rawBody,
    secret: source.signingSecret,
    now: input.now,
  });

  if (verification.result === "FAILED") {
    // Store failed events for operator inspection without setting externalId
    // so unauthenticated requests cannot poison a valid event's idempotency key.
    const failedEvent = await input.db.event.create({
      data: {
        sourceId: source.id,
        externalId: null,
        headers: allowedHeaders,
        body: rawBody,
        contentType,
        verification: "FAILED",
      },
      select: { id: true },
    });

    return {
      status: "unauthorized",
      eventId: failedEvent.id,
      reason: verification.reason,
    };
  }

  const externalId = extractExternalId(source.scheme, allowedHeaders);

  try {
    const created = await input.db.$transaction(async (tx) => {
      const event = await tx.event.create({
        data: {
          sourceId: source.id,
          externalId,
          headers: allowedHeaders,
          body: rawBody,
          contentType,
          verification: verification.result,
        },
        select: { id: true },
      });

      const enabledDestinations = await tx.destination.findMany({
        where: { sourceId: source.id, enabled: true },
        select: { id: true },
      });

      if (enabledDestinations.length > 0) {
        await tx.delivery.createMany({
          data: enabledDestinations.map((destination) => ({
            eventId: event.id,
            destinationId: destination.id,
            status: "PENDING",
          })),
        });
      }

      return {
        eventId: event.id,
        deliveryCount: enabledDestinations.length,
      };
    });

    return {
      status: "accepted",
      eventId: created.eventId,
      deliveryCount: created.deliveryCount,
      verification: verification.result,
    };
  } catch (err: unknown) {
    if (externalId !== null && isUniqueConstraintError(err)) {
      const existing = await input.db.event.findUnique({
        where: {
          sourceId_externalId: {
            sourceId: source.id,
            externalId,
          },
        },
        select: { id: true },
      });
      return {
        status: "duplicate",
        eventId: existing?.id ?? null,
      };
    }
    throw err;
  }
}
