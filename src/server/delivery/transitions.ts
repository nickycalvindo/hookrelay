import type { DeliveryStatus, PrismaClient } from "@/generated/prisma/client";
import type { DeliveryClassification } from "./classify";

export interface RecordedAttemptInput {
  number: number;
  startedAt: Date;
  durationMs: number;
  responseStatus: number | null;
  responseBody: string | null;
  error: string | null;
}

export interface RecordTransitionInput {
  db: PrismaClient;
  deliveryId: string;
  attempt: RecordedAttemptInput;
  classification: DeliveryClassification;
  now?: Date;
}

export interface TransitionResult {
  deliveryId: string;
  status: DeliveryStatus;
  attemptCount: number;
  nextAttemptAt: Date;
  completedAt: Date | null;
}

export async function recordAttemptTransition(
  input: RecordTransitionInput,
): Promise<TransitionResult> {
  const now = input.now ?? new Date();
  const { db, deliveryId, attempt, classification } = input;

  return db.$transaction(async (tx) => {
    await tx.attempt.create({
      data: {
        deliveryId,
        number: attempt.number,
        startedAt: attempt.startedAt,
        durationMs: attempt.durationMs,
        responseStatus: attempt.responseStatus,
        responseBody: attempt.responseBody,
        error: attempt.error,
      },
    });

    switch (classification.action) {
      case "success": {
        const updated = await tx.delivery.update({
          where: { id: deliveryId },
          data: {
            status: "SUCCEEDED",
            attemptCount: attempt.number,
            completedAt: now,
            lockedUntil: null,
            lastError: null,
          },
          select: {
            id: true,
            status: true,
            attemptCount: true,
            nextAttemptAt: true,
            completedAt: true,
          },
        });

        return {
          deliveryId: updated.id,
          status: updated.status,
          attemptCount: updated.attemptCount,
          nextAttemptAt: updated.nextAttemptAt,
          completedAt: updated.completedAt,
        };
      }

      case "retry": {
        const nextAttemptAt = new Date(now.getTime() + classification.delayMs);
        const updated = await tx.delivery.update({
          where: { id: deliveryId },
          data: {
            status: "PENDING",
            attemptCount: attempt.number,
            nextAttemptAt,
            completedAt: null,
            lockedUntil: null,
            lastError: classification.reason,
          },
          select: {
            id: true,
            status: true,
            attemptCount: true,
            nextAttemptAt: true,
            completedAt: true,
          },
        });

        return {
          deliveryId: updated.id,
          status: updated.status,
          attemptCount: updated.attemptCount,
          nextAttemptAt: updated.nextAttemptAt,
          completedAt: updated.completedAt,
        };
      }

      case "dead": {
        const updated = await tx.delivery.update({
          where: { id: deliveryId },
          data: {
            status: "DEAD",
            attemptCount: attempt.number,
            completedAt: now,
            lockedUntil: null,
            lastError: classification.reason,
          },
          select: {
            id: true,
            status: true,
            attemptCount: true,
            nextAttemptAt: true,
            completedAt: true,
          },
        });

        return {
          deliveryId: updated.id,
          status: updated.status,
          attemptCount: updated.attemptCount,
          nextAttemptAt: updated.nextAttemptAt,
          completedAt: updated.completedAt,
        };
      }
    }
  });
}
