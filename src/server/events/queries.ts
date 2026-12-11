import { z } from "zod";
import type { PrismaClient } from "@/generated/prisma/client";

export const DEFAULT_PAGE_SIZE = 50;
export const MAX_PAGE_SIZE = 100;

const pageSchema = {
  cursor: z.string().trim().min(1).optional(),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(MAX_PAGE_SIZE)
    .default(DEFAULT_PAGE_SIZE),
};

export const listEventsSchema = z.object({
  sourceId: z.string().trim().min(1).optional(),
  verification: z.enum(["VERIFIED", "FAILED", "SKIPPED"]).optional(),
  deliveryStatus: z.enum(["PENDING", "SUCCEEDED", "DEAD"]).optional(),
  ...pageSchema,
});

export const listDeadDeliveriesSchema = z.object(pageSchema);

export type ListEventsInput = z.input<typeof listEventsSchema>;
export type ListDeadDeliveriesInput = z.input<typeof listDeadDeliveriesSchema>;

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

function toPage<T extends { id: string }>(rows: T[], limit: number): Page<T> {
  const items = rows.slice(0, limit);
  return {
    items,
    nextCursor: rows.length > limit ? (items.at(-1)?.id ?? null) : null,
  };
}

function cursorArgs(cursor: string | undefined): {
  cursor?: { id: string };
  skip?: number;
} {
  return cursor ? { cursor: { id: cursor }, skip: 1 } : {};
}

export async function listEvents(db: PrismaClient, rawInput: ListEventsInput) {
  const parsed = listEventsSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid event filters.",
    } as const;
  }
  const { sourceId, verification, deliveryStatus, cursor, limit } = parsed.data;

  const rows = await db.event.findMany({
    where: {
      sourceId,
      verification,
      ...(deliveryStatus
        ? { deliveries: { some: { status: deliveryStatus } } }
        : {}),
    },
    orderBy: [{ receivedAt: "desc" }, { id: "desc" }],
    take: limit + 1,
    ...cursorArgs(cursor),
    select: {
      id: true,
      externalId: true,
      contentType: true,
      verification: true,
      receivedAt: true,
      source: { select: { id: true, slug: true, name: true } },
      deliveries: { select: { id: true, status: true } },
    },
  });

  return { ok: true, data: toPage(rows, limit) } as const;
}

export async function getEventDetail(db: PrismaClient, eventId: string) {
  return db.event.findUnique({
    where: { id: eventId },
    select: {
      id: true,
      externalId: true,
      headers: true,
      body: true,
      contentType: true,
      verification: true,
      receivedAt: true,
      source: { select: { id: true, slug: true, name: true } },
      deliveries: {
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: {
          id: true,
          status: true,
          attemptCount: true,
          nextAttemptAt: true,
          lastError: true,
          replayOfId: true,
          createdAt: true,
          completedAt: true,
          destination: { select: { id: true, url: true, enabled: true } },
          attempts: {
            orderBy: { number: "asc" },
            select: {
              id: true,
              number: true,
              startedAt: true,
              durationMs: true,
              responseStatus: true,
              responseBody: true,
              error: true,
            },
          },
        },
      },
    },
  });
}

export async function listDeadDeliveries(
  db: PrismaClient,
  rawInput: ListDeadDeliveriesInput,
) {
  const parsed = listDeadDeliveriesSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid pagination.",
    } as const;
  }
  const { cursor, limit } = parsed.data;

  const rows = await db.delivery.findMany({
    where: { status: "DEAD" },
    orderBy: [{ completedAt: "desc" }, { id: "desc" }],
    take: limit + 1,
    ...cursorArgs(cursor),
    select: {
      id: true,
      attemptCount: true,
      lastError: true,
      replayOfId: true,
      completedAt: true,
      destination: { select: { id: true, url: true, enabled: true } },
      event: {
        select: {
          id: true,
          receivedAt: true,
          source: { select: { id: true, slug: true, name: true } },
        },
      },
      _count: { select: { replays: true } },
    },
  });

  return { ok: true, data: toPage(rows, limit) } as const;
}
