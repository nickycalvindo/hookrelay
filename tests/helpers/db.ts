import type { PrismaClient } from "@/generated/prisma/client";
import { getDb } from "@/server/db";

export function getTestDb(): PrismaClient {
  const testDatabaseUrl = process.env["DATABASE_URL_TEST"];
  if (!testDatabaseUrl || process.env["DATABASE_URL"] !== testDatabaseUrl) {
    throw new Error(
      "Test database safety check failed: DATABASE_URL is not pointed at DATABASE_URL_TEST.",
    );
  }
  return getDb();
}

export async function resetTestDb(): Promise<void> {
  const db = getTestDb();
  await db.$executeRawUnsafe(
    'TRUNCATE TABLE "Attempt", "Delivery", "Event", "Destination", "Source" RESTART IDENTITY CASCADE',
  );
}

export async function disconnectTestDb(): Promise<void> {
  const db = getTestDb();
  await db.$disconnect();
}
