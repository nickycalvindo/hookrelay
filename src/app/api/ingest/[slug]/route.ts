import { getDb } from "@/server/db";
import {
  ingestEvent,
  MAX_INGEST_BODY_BYTES,
} from "@/server/ingest/ingest-event";

// Next.js 16.5 with cacheComponents runs all Route Handlers on the Node.js
// runtime by default and disallows exporting `runtime = "nodejs"`.

async function readBoundedRawBody(
  request: Request,
  maxBytes: number,
): Promise<Uint8Array | null> {
  const contentLengthHeader = request.headers.get("content-length");
  if (contentLengthHeader !== null) {
    const declaredLength = Number(contentLengthHeader);
    if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
      return null;
    }
  }

  if (!request.body) {
    return new Uint8Array(0);
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      if (!value) {
        continue;
      }

      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const result = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return result;
}

export async function POST(
  request: Request,
  context: { params: Promise<{ slug: string }> },
): Promise<Response> {
  const rawBody = await readBoundedRawBody(request, MAX_INGEST_BODY_BYTES);
  if (rawBody === null) {
    return Response.json(
      { error: "Payload exceeds 256 KiB limit" },
      { status: 413 },
    );
  }

  const { slug } = await context.params;
  const result = await ingestEvent({
    db: getDb(),
    slug,
    headers: request.headers,
    body: rawBody,
  });

  switch (result.status) {
    case "not_found":
      return Response.json({ error: "Source not found" }, { status: 404 });

    case "payload_too_large":
      return Response.json(
        { error: "Payload exceeds 256 KiB limit" },
        { status: 413 },
      );

    case "unauthorized":
      return Response.json(
        { error: "Invalid webhook signature", eventId: result.eventId },
        { status: 401 },
      );

    case "duplicate":
      return Response.json(
        { status: "duplicate", eventId: result.eventId },
        { status: 200 },
      );

    case "accepted":
      return Response.json(
        {
          status: "accepted",
          eventId: result.eventId,
          deliveries: result.deliveryCount,
        },
        { status: 202 },
      );
  }
}
