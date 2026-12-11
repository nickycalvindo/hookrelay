import { Buffer } from "node:buffer";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { POST } from "@/app/api/ingest/[slug]/route";
import { MAX_INGEST_BODY_BYTES } from "@/server/ingest/ingest-event";
import { signStandardWebhook } from "@/server/signing";
import { disconnectTestDb, getTestDb, resetTestDb } from "../helpers/db";

const SOURCE_SECRET = `whsec_${Buffer.from("0123456789abcdef0123456789abcdef").toString("base64")}`;
const DEST_SECRET = `whsec_${Buffer.from("fedcba9876543210fedcba9876543210").toString("base64")}`;

async function createSourceWithDestinations(
  slug: string,
  destinations: Array<{ url: string; enabled: boolean }>,
) {
  const db = getTestDb();
  return db.source.create({
    data: {
      slug,
      name: `Source ${slug}`,
      scheme: "STANDARD_WEBHOOKS",
      signingSecret: SOURCE_SECRET,
      destinations: {
        create: destinations.map((d) => ({
          url: d.url,
          signingSecret: DEST_SECRET,
          enabled: d.enabled,
        })),
      },
    },
    include: { destinations: true },
  });
}

function buildSignedRequest(
  slug: string,
  body: Uint8Array,
  webhookId: string,
  extraHeaders?: Record<string, string>,
): Request {
  const signedHeaders = signStandardWebhook({
    id: webhookId,
    body,
    secret: SOURCE_SECRET,
  });

  return new Request(`http://localhost:3000/api/ingest/${slug}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...signedHeaders,
      ...extraHeaders,
    },
    body: Uint8Array.from(body),
  });
}

describe("POST /api/ingest/[slug]", () => {
  beforeEach(async () => {
    await resetTestDb();
  });

  afterAll(async () => {
    await disconnectTestDb();
  });

  it("I1: valid signed POST with 2 enabled destinations returns 202, stores 1 VERIFIED event and 2 PENDING deliveries", async () => {
    const db = getTestDb();
    await createSourceWithDestinations("payments", [
      { url: "https://svc-a.example.com/hook", enabled: true },
      { url: "https://svc-b.example.com/hook", enabled: true },
    ]);

    const payload = Buffer.from(
      JSON.stringify({ type: "payment.succeeded", amount: 5000 }),
      "utf8",
    );
    const req = buildSignedRequest("payments", payload, "msg_i1_001", {
      Authorization: "Bearer should-be-stripped",
      Cookie: "session=should-be-stripped",
      "X-Request-Id": "req-123",
    });

    const res = await POST(req, { params: Promise.resolve({ slug: "payments" }) });
    expect(res.status).toBe(202);

    const events = await db.event.findMany({ include: { deliveries: true } });
    expect(events).toHaveLength(1);

    const event = events[0];
    expect(event).toBeDefined();
    expect(event?.verification).toBe("VERIFIED");
    expect(event?.externalId).toBe("msg_i1_001");
    expect(event?.contentType).toBe("application/json");
    expect(Buffer.from(event!.body)).toEqual(payload);

    const storedHeaders = event?.headers as Record<string, string>;
    expect(storedHeaders["webhook-id"]).toBe("msg_i1_001");
    expect(storedHeaders["x-request-id"]).toBe("req-123");
    expect(storedHeaders["authorization"]).toBeUndefined();
    expect(storedHeaders["cookie"]).toBeUndefined();

    expect(event?.deliveries).toHaveLength(2);
    for (const delivery of event!.deliveries) {
      expect(delivery.status).toBe("PENDING");
      expect(delivery.attemptCount).toBe(0);
      expect(delivery.completedAt).toBeNull();
    }
  });

  it("I2: invalid signature returns 401, stores event as FAILED with 0 deliveries", async () => {
    const db = getTestDb();
    await createSourceWithDestinations("payments", [
      { url: "https://svc-a.example.com/hook", enabled: true },
    ]);

    const payload = Buffer.from('{"type":"charge.failed"}', "utf8");
    const req = new Request("http://localhost:3000/api/ingest/payments", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "webhook-id": "msg_i2_bad",
        "webhook-timestamp": String(Math.floor(Date.now() / 1000)),
        "webhook-signature": `v1,${Buffer.alloc(32, 0).toString("base64")}`,
      },
      body: payload,
    });

    const res = await POST(req, { params: Promise.resolve({ slug: "payments" }) });
    expect(res.status).toBe(401);

    const events = await db.event.findMany({ include: { deliveries: true } });
    expect(events).toHaveLength(1);
    expect(events[0]?.verification).toBe("FAILED");
    expect(events[0]?.deliveries).toHaveLength(0);
  });

  it("I3: same webhook-id sent twice returns 200 on second call with still 1 event and 2 deliveries", async () => {
    const db = getTestDb();
    await createSourceWithDestinations("orders", [
      { url: "https://svc-a.example.com/hook", enabled: true },
      { url: "https://svc-b.example.com/hook", enabled: true },
    ]);

    const payload = Buffer.from('{"orderId":"ord_42"}', "utf8");
    const req1 = buildSignedRequest("orders", payload, "msg_i3_dup");
    const req2 = buildSignedRequest("orders", payload, "msg_i3_dup");

    const res1 = await POST(req1, { params: Promise.resolve({ slug: "orders" }) });
    expect(res1.status).toBe(202);

    const res2 = await POST(req2, { params: Promise.resolve({ slug: "orders" }) });
    expect(res2.status).toBe(200);

    const [eventCount, deliveryCount] = await Promise.all([
      db.event.count(),
      db.delivery.count(),
    ]);
    expect(eventCount).toBe(1);
    expect(deliveryCount).toBe(2);
  });

  it("I4: body of 256 KiB + 1 returns 413 and stores nothing", async () => {
    const db = getTestDb();
    await createSourceWithDestinations("big-payload", [
      { url: "https://svc-a.example.com/hook", enabled: true },
    ]);

    const oversized = new Uint8Array(MAX_INGEST_BODY_BYTES + 1);
    oversized.fill(0x61); // 'a'

    // Case 1: with explicit content-length header (rejected before reading stream)
    const reqWithLength = new Request(
      "http://localhost:3000/api/ingest/big-payload",
      {
        method: "POST",
        headers: {
          "content-type": "application/octet-stream",
          "content-length": String(oversized.byteLength),
        },
        body: oversized,
      },
    );
    const res1 = await POST(reqWithLength, {
      params: Promise.resolve({ slug: "big-payload" }),
    });
    expect(res1.status).toBe(413);

    // Case 2: streamed body without content-length header (rejected mid-stream)
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(oversized.subarray(0, 128 * 1024));
        controller.enqueue(oversized.subarray(128 * 1024));
        controller.close();
      },
    });
    const reqStreamed = new Request(
      "http://localhost:3000/api/ingest/big-payload",
      {
        method: "POST",
        headers: { "content-type": "application/octet-stream" },
        body: stream,
        duplex: "half",
      } as RequestInit,
    );
    const res2 = await POST(reqStreamed, {
      params: Promise.resolve({ slug: "big-payload" }),
    });
    expect(res2.status).toBe(413);

    expect(await db.event.count()).toBe(0);
    expect(await db.delivery.count()).toBe(0);
  });

  it("I5: unknown slug returns 404 and stores nothing", async () => {
    const db = getTestDb();
    const payload = Buffer.from('{"hello":"world"}', "utf8");
    const req = buildSignedRequest("does-not-exist", payload, "msg_i5_404");

    const res = await POST(req, {
      params: Promise.resolve({ slug: "does-not-exist" }),
    });
    expect(res.status).toBe(404);

    expect(await db.event.count()).toBe(0);
    expect(await db.delivery.count()).toBe(0);
  });

  it("I6: disabled destination receives no delivery", async () => {
    const db = getTestDb();
    const source = await createSourceWithDestinations("partial", [
      { url: "https://enabled.example.com/hook", enabled: true },
      { url: "https://disabled.example.com/hook", enabled: false },
    ]);

    const enabledDest = source.destinations.find((d) => d.enabled);
    expect(enabledDest).toBeDefined();

    const payload = Buffer.from('{"event":"user.updated"}', "utf8");
    const req = buildSignedRequest("partial", payload, "msg_i6_001");

    const res = await POST(req, { params: Promise.resolve({ slug: "partial" }) });
    expect(res.status).toBe(202);

    const deliveries = await db.delivery.findMany();
    expect(deliveries).toHaveLength(1);
    expect(deliveries[0]?.destinationId).toBe(enabledDest?.id);
  });
});
