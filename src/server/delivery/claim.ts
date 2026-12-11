import type { PrismaClient } from "@/generated/prisma/client";

export const DEFAULT_CLAIM_BATCH_SIZE = 10;
export const DEFAULT_LEASE_SECONDS = 30;

export interface ClaimOptions {
  batchSize?: number;
  leaseSeconds?: number;
}

export async function claimDueDeliveries(
  db: PrismaClient,
  options: ClaimOptions = {},
): Promise<string[]> {
  const batchSize = options.batchSize ?? DEFAULT_CLAIM_BATCH_SIZE;
  const leaseSeconds = options.leaseSeconds ?? DEFAULT_LEASE_SECONDS;

  if (!Number.isInteger(batchSize) || batchSize < 1) {
    throw new RangeError(`batchSize must be a positive integer, got ${batchSize}`);
  }
  if (!Number.isInteger(leaseSeconds) || leaseSeconds < 1) {
    throw new RangeError(
      `leaseSeconds must be a positive integer, got ${leaseSeconds}`,
    );
  }

  const rows = await db.$queryRaw<Array<{ id: string }>>`
    UPDATE "Delivery"
    SET "lockedUntil" = now() + (${leaseSeconds}::int * interval '1 second')
    WHERE id IN (
      SELECT id FROM "Delivery"
      WHERE status = 'PENDING'
        AND "nextAttemptAt" <= now()
        AND ("lockedUntil" IS NULL OR "lockedUntil" < now())
      ORDER BY "nextAttemptAt"
      LIMIT ${batchSize}::int
      FOR UPDATE SKIP LOCKED
    )
    RETURNING id
  `;

  return rows.map((row) => row.id);
}
