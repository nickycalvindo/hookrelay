import { Buffer } from "node:buffer";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type {
  DeliveryStatus,
  VerificationResult,
} from "@/generated/prisma/client";
import { replayDelivery } from "@/server/delivery/replay";
import {
  getEventDetail,
  listDeadDeliveries,
  listEvents,
} from "@/server/events/queries";
import { disconnectTestDb, getTestDb, resetTestDb } from "../helpers/db";

async function seedSource(slug = "src-events") {
  const db = getTestDb();
  const source = await db.source.create({
    data: { slug, name: slug, scheme: "NONE", signingSecret: "" },
  });
  const destination = await db.destination.create({
    data: {
      sourceId: source.id,
      url: "https://receiver.example.com/hook",
      signingSecret: "whsec_dGVzdA==",
    },
  });
  return { source, destination };
}

async function seedEvent(
  sourceId: string,
  options: {
    receivedAt?: Date;
    verification?: VerificationResult;
    body?: string;
  } = {},
) {
  return getTestDb().event.create({
    data: {
      sourceId,
      headers: { "content-type": "application/json", "webhook-id": "msg_1" },
      body: Uint8Array.from(
        Buffer.from(options.body ?? '{"type":"invoice.paid"}', "utf8"),
      ),
      contentType: "application/json",
      verification: options.verification ?? "SKIPPED",
      receivedAt: options.receivedAt,
    },
  });
}

async function seedDelivery(
  eventId: string,
  destinationId: string,
  status: DeliveryStatus,
  completedAt: Date | null = status === "PENDING" ? null : new Date(),
) {
  return getTestDb().delivery.create({
    data: {
      eventId,
      destinationId,
      status,
      attemptCount: status === "PENDING" ? 0 : 1,
      lastError: status === "DEAD" ? "HTTP 400" : null,
      completedAt,
    },
  });
}

describe("event queries and dead-letter replay", () => {
  beforeEach(async () => {
    await resetTestDb();
  });

  afterAll(async () => {
    await disconnectTestDb();
  });

  it("I13: replaying a DEAD delivery creates a new PENDING delivery with replayOfId and leaves the original unchanged", async () => {
    const db = getTestDb();
    const { source, destination } = await seedSource();
    const event = await seedEvent(source.id);
    const dead = await seedDelivery(event.id, destination.id, "DEAD");
    await db.attempt.create({
      data: {
        deliveryId: dead.id,
        number: 1,
        startedAt: new Date(),
        durationMs: 12,
        responseStatus: 400,
      },
    });
    const before = await db.delivery.findUniqueOrThrow({
      where: { id: dead.id },
      include: { attempts: true },
    });

    const result = await replayDelivery(db, dead.id);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const replay = await db.delivery.findUniqueOrThrow({
      where: { id: result.data.id },
      include: { attempts: true },
    });
    expect(replay.id).not.toBe(dead.id);
    expect(replay).toMatchObject({
      eventId: event.id,
      destinationId: destination.id,
      status: "PENDING",
      attemptCount: 0,
      replayOfId: dead.id,
      completedAt: null,
      lockedUntil: null,
      lastError: null,
    });
    expect(replay.attempts).toHaveLength(0);

    const after = await db.delivery.findUniqueOrThrow({
      where: { id: dead.id },
      include: { attempts: true },
    });
    expect(after).toEqual(before);
  });

  it("replays SUCCEEDED deliveries but rejects PENDING, unknown, and disabled-destination deliveries", async () => {
    const db = getTestDb();
    const { source, destination } = await seedSource();
    const event = await seedEvent(source.id);

    const succeeded = await seedDelivery(event.id, destination.id, "SUCCEEDED");
    const ok = await replayDelivery(db, succeeded.id);
    expect(ok).toMatchObject({ ok: true, data: { replayOfId: succeeded.id } });

    const pending = await seedDelivery(event.id, destination.id, "PENDING");
    expect(await replayDelivery(db, pending.id)).toEqual({
      ok: false,
      error: "Only DEAD or SUCCEEDED deliveries can be replayed.",
    });

    expect(await replayDelivery(db, "missing-id")).toEqual({
      ok: false,
      error: "Delivery not found.",
    });

    const dead = await seedDelivery(event.id, destination.id, "DEAD");
    await db.destination.update({
      where: { id: destination.id },
      data: { enabled: false },
    });
    expect(await replayDelivery(db, dead.id)).toEqual({
      ok: false,
      error: "Destination is disabled.",
    });

    // Only the one SUCCEEDED replay was inserted.
    expect(
      await db.delivery.count({ where: { replayOfId: { not: null } } }),
    ).toBe(1);
  });

  it("lists events newest first with source, verification, and delivery-status filters", async () => {
    const db = getTestDb();
    const a = await seedSource("src-a");
    const b = await seedSource("src-b");
    const base = Date.now() - 60_000;

    const e1 = await seedEvent(a.source.id, { receivedAt: new Date(base) });
    const e2 = await seedEvent(a.source.id, {
      receivedAt: new Date(base + 1000),
      verification: "FAILED",
    });
    const e3 = await seedEvent(b.source.id, {
      receivedAt: new Date(base + 2000),
    });
    await seedDelivery(e1.id, a.destination.id, "DEAD");
    await seedDelivery(e3.id, b.destination.id, "SUCCEEDED");

    const all = await listEvents(db, {});
    expect(all.ok).toBe(true);
    if (!all.ok) return;
    expect(all.data.items.map((e) => e.id)).toEqual([e3.id, e2.id, e1.id]);
    expect(all.data.nextCursor).toBeNull();
    expect(all.data.items[0]?.source.slug).toBe("src-b");
    expect(all.data.items[2]?.deliveries).toEqual([
      expect.objectContaining({ status: "DEAD" }),
    ]);

    const bySource = await listEvents(db, { sourceId: a.source.id });
    expect(bySource.ok && bySource.data.items.map((e) => e.id)).toEqual([
      e2.id,
      e1.id,
    ]);

    const failed = await listEvents(db, { verification: "FAILED" });
    expect(failed.ok && failed.data.items.map((e) => e.id)).toEqual([e2.id]);

    const dead = await listEvents(db, { deliveryStatus: "DEAD" });
    expect(dead.ok && dead.data.items.map((e) => e.id)).toEqual([e1.id]);

    expect(await listEvents(db, { limit: "0" })).toMatchObject({ ok: false });
  });

  it("paginates events with a cursor without overlap or gaps", async () => {
    const db = getTestDb();
    const { source } = await seedSource();
    const base = Date.now() - 60_000;
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) {
      const e = await seedEvent(source.id, {
        receivedAt: new Date(base + i * 1000),
      });
      ids.unshift(e.id);
    }

    const seen: string[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < 5; page++) {
      const res = await listEvents(db, { limit: 2, cursor });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      seen.push(...res.data.items.map((e) => e.id));
      if (!res.data.nextCursor) break;
      cursor = res.data.nextCursor;
    }
    expect(seen).toEqual(ids);
  });

  it("returns event detail with headers, raw body, and deliveries with ordered attempts", async () => {
    const db = getTestDb();
    const { source, destination } = await seedSource();
    const event = await seedEvent(source.id, { body: '{"exact":"bytes"}' });
    const dead = await seedDelivery(event.id, destination.id, "DEAD");
    for (const number of [2, 1]) {
      await db.attempt.create({
        data: {
          deliveryId: dead.id,
          number,
          startedAt: new Date(),
          durationMs: 5,
          responseStatus: 500,
        },
      });
    }
    const replay = await replayDelivery(db, dead.id);
    expect(replay.ok).toBe(true);

    const detail = await getEventDetail(db, event.id);
    expect(detail).not.toBeNull();
    if (!detail) return;
    expect(detail.headers).toEqual({
      "content-type": "application/json",
      "webhook-id": "msg_1",
    });
    expect(Buffer.from(detail.body).toString("utf8")).toBe('{"exact":"bytes"}');
    expect(detail.source.slug).toBe("src-events");
    expect(detail.deliveries.map((d) => d.status)).toEqual(["DEAD", "PENDING"]);
    expect(detail.deliveries[0]?.attempts.map((a) => a.number)).toEqual([1, 2]);
    expect(detail.deliveries[1]?.replayOfId).toBe(dead.id);
    expect(detail.deliveries[0]?.destination.url).toBe(destination.url);

    expect(await getEventDetail(db, "missing-id")).toBeNull();
  });

  it("lists only DEAD deliveries, most recently failed first, with replay counts", async () => {
    const db = getTestDb();
    const { source, destination } = await seedSource();
    const event = await seedEvent(source.id);
    const base = Date.now() - 60_000;
    const older = await seedDelivery(
      event.id,
      destination.id,
      "DEAD",
      new Date(base),
    );
    const newer = await seedDelivery(
      event.id,
      destination.id,
      "DEAD",
      new Date(base + 1000),
    );
    await seedDelivery(event.id, destination.id, "SUCCEEDED");
    await seedDelivery(event.id, destination.id, "PENDING");
    await replayDelivery(db, older.id);

    const res = await listDeadDeliveries(db, {});
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data.items.map((d) => d.id)).toEqual([newer.id, older.id]);
    expect(res.data.items.map((d) => d._count.replays)).toEqual([0, 1]);
    expect(res.data.items[0]?.event.source.slug).toBe("src-events");
    expect(res.data.items[0]?.lastError).toBe("HTTP 400");

    const page1 = await listDeadDeliveries(db, { limit: 1 });
    expect(page1.ok && page1.data.nextCursor).toBe(newer.id);
    const page2 = await listDeadDeliveries(db, {
      limit: 1,
      cursor: newer.id,
    });
    expect(page2.ok && page2.data.items.map((d) => d.id)).toEqual([older.id]);
    expect(page2.ok && page2.data.nextCursor).toBeNull();
  });
});
