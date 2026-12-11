import type { PrismaClient } from "@/generated/prisma/client";
import type { ServiceResult } from "@/server/sources/service";

// Replay never touches the original: it inserts a fresh PENDING delivery that
// the worker claims and dispatches like any other, so the send-time SSRF guard
// in dispatch.ts still runs against the destination's current URL.
export async function replayDelivery(
  db: PrismaClient,
  deliveryId: string,
): Promise<ServiceResult<{ id: string; replayOfId: string }>> {
  const original = await db.delivery.findUnique({
    where: { id: deliveryId },
    select: {
      id: true,
      status: true,
      eventId: true,
      destinationId: true,
      destination: { select: { enabled: true } },
    },
  });

  if (!original) {
    return { ok: false, error: "Delivery not found." };
  }
  if (original.status === "PENDING") {
    return {
      ok: false,
      error: "Only DEAD or SUCCEEDED deliveries can be replayed.",
    };
  }
  if (!original.destination.enabled) {
    return { ok: false, error: "Destination is disabled." };
  }

  const created = await db.delivery.create({
    data: {
      eventId: original.eventId,
      destinationId: original.destinationId,
      replayOfId: original.id,
    },
    select: { id: true },
  });

  return {
    ok: true,
    data: { id: created.id, replayOfId: original.id },
  };
}
