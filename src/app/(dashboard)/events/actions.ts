"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdminSession } from "@/server/auth/require-admin";
import { getDb } from "@/server/db";
import { replayDelivery } from "@/server/delivery/replay";

const replayFormSchema = z.object({
  deliveryId: z.string().trim().min(1, "Delivery ID is required."),
  eventId: z.string().trim().min(1).optional(),
});

export type ReplayActionState =
  | { ok: true; replayId: string }
  | { ok: false; error: string }
  | null;

export async function replayDeliveryAction(
  _prevState: ReplayActionState,
  formData: FormData,
): Promise<ReplayActionState> {
  await requireAdminSession();

  const parsed = replayFormSchema.safeParse({
    deliveryId: formData.get("deliveryId"),
    eventId: formData.get("eventId") || undefined,
  });

  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid replay request.",
    };
  }

  const result = await replayDelivery(getDb(), parsed.data.deliveryId);
  if (!result.ok) {
    return { ok: false, error: result.error };
  }

  revalidatePath("/");
  revalidatePath("/dead");
  if (parsed.data.eventId) {
    revalidatePath(`/events/${parsed.data.eventId}`);
  }

  return { ok: true, replayId: result.data.id };
}