import { Buffer } from "node:buffer";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { claimDueDeliveries } from "@/server/delivery/claim";
import {
  dispatchDelivery,
  MAX_RESPONSE_BODY_BYTES,
} from "@/server/delivery/dispatch";
import { verifyStandardWebhook } from "@/server/signing";
import { createWorker } from "@/worker/index";
import { disconnectTestDb, getTestDb, resetTestDb } from "../helpers/db";
import {
  type FakeReceiver,
  startFakeReceiver,
} from "../helpers/fake-receiver";

const SOURCE_SECRET = `whsec_${Buffer.from("0123456789abcdef0123456789abcdef").toString("base64")}`;
const DEST_SECRET = `whsec_${Buffer.from("fedcba9876543210fedcba9876543210").toString("base64")}`;

async function seedDeliveries(options: {
  url: string;
  count?: number;
  body?: string;
  nextAttemptAt?: Date;
  lockedUntil?: Date | null;
}) {
  const db = getTestDb();
  const count = options.count ?? 1;
  const body = Buffer.from(options.body ?? '{"event":"invoice.paid"}', "utf8");
  const nextAttemptAt = options.nextAttemptAt ?? new Date(Date.now() - 60_000);

  const source = await db.source.create({
    data: {
      slug: `src-${Math.random().toString(36).slice(2, 10)}`,
      name: "Test Source",
      scheme: "STANDARD_WEBHOOKS",
      signingSecret: SOURCE_SECRET,
    },
  });

  const destination = await db.destination.create({
    data: {
      sourceId: source.id,
      url: options.url,
      signingSecret: DEST_SECRET,
      enabled: true,
    },
  });

  const event = await db.event.create({
    data: {
      sourceId: source.id,
      externalId: `evt_${Math.random().toString(36).slice(2, 10)}`,
      headers: { "content-type": "application/json" },
      body: Uint8Array.from(body),
      contentType: "application/json",
      verification: "VERIFIED",
    },
  });

  const deliveries = [];
  for (let i = 0; i < count; i++) {
    const delivery = await db.delivery.create({
      data: {
        eventId: event.id,
        destinationId: destination.id,
        status: "PENDING",
        nextAttemptAt: new Date(nextAttemptAt.getTime() + i),
        lockedUntil: options.lockedUntil ?? null,
      },
    });
    deliveries.push(delivery);
  }

  return { source, destination, event, deliveries };
}

function toStringHeaders(
  headers: Record<string, string | string[] | undefined>,
): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(headers)) {
    out[k] = Array.isArray(v) ? v.join(", ") : v;
  }
  return out;
}

describe("worker delivery execution and SKIP LOCKED claiming", () => {
  let receiver: FakeReceiver;

  beforeAll(async () => {
    receiver = await startFakeReceiver();
  });

  beforeEach(async () => {
    receiver.reset();
    await resetTestDb();
  });

  afterAll(async () => {
    await receiver.close();
    await disconnectTestDb();
  });

  it("I7: receiver returns 200 -> delivery SUCCEEDED, 1 attempt, completedAt set, valid outgoing signature", async () => {
    const db = getTestDb();
    const payload = JSON.stringify({ event: "order.completed", id: 99 });
    const oversizedResponse = "x".repeat(MAX_RESPONSE_BODY_BYTES + 500);

    receiver.setHandler((_req, res) => {
      res.writeHead(200, { "content-type": "text/plain" });
      res.end(oversizedResponse);
    });

    const { deliveries } = await seedDeliveries({
      url: receiver.url,
      body: payload,
    });
    const deliveryId = deliveries[0]!.id;

    const claimed = await claimDueDeliveries(db, { batchSize: 10 });
    expect(claimed).toEqual([deliveryId]);

    const result = await dispatchDelivery(db, deliveryId, {
      allowPrivateDestinations: true,
    });
    expect(result?.status).toBe("SUCCEEDED");
    expect(result?.attemptCount).toBe(1);
    expect(result?.completedAt).not.toBeNull();

    expect(receiver.requests).toHaveLength(1);
    const received = receiver.requests[0]!;
    expect(received.method).toBe("POST");
    expect(received.body.toString("utf8")).toBe(payload);

    // Verify outgoing Standard Webhooks signature with our own verifier
    const sigCheck = verifyStandardWebhook({
      headers: toStringHeaders(received.headers),
      body: received.body,
      secret: DEST_SECRET,
    });
    expect(sigCheck.valid).toBe(true);

    const updated = await db.delivery.findUniqueOrThrow({
      where: { id: deliveryId },
      include: { attempts: true },
    });
    expect(updated.status).toBe("SUCCEEDED");
    expect(updated.attemptCount).toBe(1);
    expect(updated.completedAt).not.toBeNull();
    expect(updated.lockedUntil).toBeNull();
    expect(updated.attempts).toHaveLength(1);
    expect(updated.attempts[0]?.number).toBe(1);
    expect(updated.attempts[0]?.responseStatus).toBe(200);
    // Response body is capped to first 2 KiB
    expect(updated.attempts[0]?.responseBody?.length).toBe(
      MAX_RESPONSE_BODY_BYTES,
    );
  });

  it("I8: receiver returns 500 then 200 -> first reschedules with nextAttemptAt > now, second succeeds", async () => {
    const db = getTestDb();
    let callCount = 0;

    receiver.setHandler((_req, res) => {
      callCount += 1;
      if (callCount === 1) {
        res.writeHead(500, { "content-type": "text/plain" });
        res.end("temporary outage");
        return;
      }
      res.writeHead(200, { "content-type": "text/plain" });
      res.end("recovered");
    });

    const { deliveries } = await seedDeliveries({ url: receiver.url });
    const deliveryId = deliveries[0]!.id;

    const beforeAttempt = Date.now();
    const firstClaim = await claimDueDeliveries(db);
    expect(firstClaim).toEqual([deliveryId]);

    const firstResult = await dispatchDelivery(db, deliveryId, {
      allowPrivateDestinations: true,
      rng: () => 1, // deterministic 5s backoff
    });
    expect(firstResult?.status).toBe("PENDING");
    expect(firstResult?.attemptCount).toBe(1);
    expect(firstResult?.completedAt).toBeNull();
    expect(firstResult!.nextAttemptAt.getTime()).toBeGreaterThan(beforeAttempt);

    // Not due yet
    expect(await claimDueDeliveries(db)).toEqual([]);

    // Advance time by moving nextAttemptAt into the past
    await db.delivery.update({
      where: { id: deliveryId },
      data: { nextAttemptAt: new Date(Date.now() - 60_000) },
    });

    const secondClaim = await claimDueDeliveries(db);
    expect(secondClaim).toEqual([deliveryId]);

    const secondResult = await dispatchDelivery(db, deliveryId, {
      allowPrivateDestinations: true,
    });
    expect(secondResult?.status).toBe("SUCCEEDED");
    expect(secondResult?.attemptCount).toBe(2);
    expect(secondResult?.completedAt).not.toBeNull();

    const attempts = await db.attempt.findMany({
      where: { deliveryId },
      orderBy: { number: "asc" },
    });
    expect(attempts.map((a) => [a.number, a.responseStatus])).toEqual([
      [1, 500],
      [2, 200],
    ]);
  });

  it("I9: receiver returns 400 -> DEAD after 1 attempt; 429 honors Retry-After; 302 redirect is DEAD", async () => {
    const db = getTestDb();

    // 400 -> DEAD
    receiver.setHandler((_req, res) => {
      res.writeHead(400, { "content-type": "text/plain" });
      res.end("bad payload");
    });
    const { deliveries: d400 } = await seedDeliveries({ url: receiver.url });
    const res400 = await dispatchDelivery(db, d400[0]!.id, {
      allowPrivateDestinations: true,
    });
    expect(res400?.status).toBe("DEAD");
    expect(res400?.attemptCount).toBe(1);
    expect(res400?.completedAt).not.toBeNull();

    // 302 redirect -> DEAD (redirect: "manual")
    receiver.setHandler((_req, res) => {
      res.writeHead(302, { location: "http://127.0.0.1/elsewhere" });
      res.end();
    });
    const { deliveries: d302 } = await seedDeliveries({ url: receiver.url });
    const res302 = await dispatchDelivery(db, d302[0]!.id, {
      allowPrivateDestinations: true,
    });
    expect(res302?.status).toBe("DEAD");
    expect(res302?.attemptCount).toBe(1);

    // 429 with Retry-After: 45 -> PENDING scheduled ~45s in future
    receiver.setHandler((_req, res) => {
      res.writeHead(429, { "retry-after": "45" });
      res.end("slow down");
    });
    const fixedNow = Date.now();
    const { deliveries: d429 } = await seedDeliveries({ url: receiver.url });
    const res429 = await dispatchDelivery(db, d429[0]!.id, {
      allowPrivateDestinations: true,
      now: () => fixedNow,
    });
    expect(res429?.status).toBe("PENDING");
    expect(res429?.nextAttemptAt.getTime()).toBe(fixedNow + 45_000);
  });

  it("I10: receiver hangs longer than timeout -> records timeout error and reschedules", async () => {
    const db = getTestDb();

    receiver.setHandler(() => {
      // Intentionally never respond so AbortSignal.timeout triggers
    });

    const { deliveries } = await seedDeliveries({ url: receiver.url });
    const deliveryId = deliveries[0]!.id;

    const before = Date.now();
    const result = await dispatchDelivery(db, deliveryId, {
      allowPrivateDestinations: true,
      timeoutMs: 150,
      rng: () => 1,
    });

    expect(result?.status).toBe("PENDING");
    expect(result?.attemptCount).toBe(1);
    expect(result?.completedAt).toBeNull();
    expect(result!.nextAttemptAt.getTime()).toBeGreaterThan(before);

    const attempt = await db.attempt.findUniqueOrThrow({
      where: { deliveryId_number: { deliveryId, number: 1 } },
    });
    expect(attempt.responseStatus).toBeNull();
    expect(attempt.error).toContain("timeout");
  });

  it("I11: 20 due deliveries with 4 parallel claim(10) calls do not overlap and cover all 20", async () => {
    const db = getTestDb();
    const { deliveries } = await seedDeliveries({
      url: receiver.url,
      count: 20,
    });
    const expectedIds = new Set(deliveries.map((d) => d.id));

    const results = await Promise.all([
      claimDueDeliveries(db, { batchSize: 10 }),
      claimDueDeliveries(db, { batchSize: 10 }),
      claimDueDeliveries(db, { batchSize: 10 }),
      claimDueDeliveries(db, { batchSize: 10 }),
    ]);

    const flat = results.flat();
    const unique = new Set(flat);

    expect(flat).toHaveLength(20);
    expect(unique.size).toBe(20);
    expect(unique).toEqual(expectedIds);
  });

  it("I12: expired lease is claimed again; future lease is not claimed", async () => {
    const db = getTestDb();
    const past = new Date(Date.now() - 60_000);
    const future = new Date(Date.now() + 60_000);

    const { deliveries: expired } = await seedDeliveries({
      url: receiver.url,
      lockedUntil: past,
    });
    const { deliveries: active } = await seedDeliveries({
      url: receiver.url,
      lockedUntil: future,
    });

    const claimed = await claimDueDeliveries(db, { batchSize: 10 });
    expect(claimed).toEqual([expired[0]!.id]);
    expect(claimed).not.toContain(active[0]!.id);
  });

  it("I14: graceful shutdown stops claiming new deliveries and finishes in-flight attempt before exit", async () => {
    const db = getTestDb();
    const { deliveries } = await seedDeliveries({
      url: receiver.url,
      count: 2,
      nextAttemptAt: new Date(Date.now() - 5000),
    });
    const firstId = deliveries[0]!.id;
    const secondId = deliveries[1]!.id;

    let markInFlight!: () => void;
    const inFlightStarted = new Promise<void>((resolve) => {
      markInFlight = resolve;
    });

    receiver.setHandler((_req, res) => {
      markInFlight();
      setTimeout(() => {
        res.writeHead(200, { "content-type": "text/plain" });
        res.end("finished in-flight");
      }, 250);
    });

    const worker = createWorker({
      db,
      batchSize: 1,
      pollIntervalMs: 50,
      heartbeatIntervalMs: 0,
      dispatchOptions: { allowPrivateDestinations: true },
      log: () => {},
    });

    worker.start();
    await inFlightStarted;

    // Trigger graceful stop while first delivery is in flight
    await worker.stop();

    const [first, second] = await Promise.all([
      db.delivery.findUniqueOrThrow({
        where: { id: firstId },
        include: { attempts: true },
      }),
      db.delivery.findUniqueOrThrow({
        where: { id: secondId },
        include: { attempts: true },
      }),
    ]);

    expect(first.status).toBe("SUCCEEDED");
    expect(first.attemptCount).toBe(1);
    expect(first.attempts).toHaveLength(1);

    expect(second.status).toBe("PENDING");
    expect(second.attemptCount).toBe(0);
    expect(second.lockedUntil).toBeNull();
    expect(second.attempts).toHaveLength(0);
    expect(receiver.requests).toHaveLength(1);
  });

  it("SSRF send-time guard blocks private IPs and DNS rebinding before fetch, marking delivery DEAD", async () => {
    const db = getTestDb();

    // 1. Direct loopback destination blocked when allowPrivateDestinations is false
    const { deliveries: direct } = await seedDeliveries({ url: receiver.url });
    const directRes = await dispatchDelivery(db, direct[0]!.id, {
      allowPrivateDestinations: false,
    });
    expect(directRes?.status).toBe("DEAD");
    expect(directRes?.attemptCount).toBe(1);
    expect(directRes?.completedAt).not.toBeNull();
    expect(receiver.requests).toHaveLength(0);

    const directAttempt = await db.attempt.findUniqueOrThrow({
      where: { deliveryId_number: { deliveryId: direct[0]!.id, number: 1 } },
    });
    expect(directAttempt.responseStatus).toBeNull();
    expect(directAttempt.error).toMatch(/^ssrf-blocked:/);

    // 2. Hostname rebinding to private IP at send time blocked before fetch
    const { deliveries: rebind } = await seedDeliveries({
      url: "https://rebind.example.com/hook",
    });
    const rebindRes = await dispatchDelivery(db, rebind[0]!.id, {
      allowPrivateDestinations: false,
      lookup: async () => [{ address: "169.254.169.254", family: 4 }],
    });
    expect(rebindRes?.status).toBe("DEAD");
    expect(rebindRes?.attemptCount).toBe(1);

    const rebindAttempt = await db.attempt.findUniqueOrThrow({
      where: { deliveryId_number: { deliveryId: rebind[0]!.id, number: 1 } },
    });
    expect(rebindAttempt.error).toContain("169.254.169.254");
    expect(receiver.requests).toHaveLength(0);
  });
});
