import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { getDbEnv } from "@/server/env";

const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient;
};

export function createDb(connectionString: string): PrismaClient {
  const adapter = new PrismaPg({ connectionString });
  return new PrismaClient({ adapter });
}

export function getDb(): PrismaClient {
  if (globalForPrisma.prisma) {
    return globalForPrisma.prisma;
  }

  const env = getDbEnv();
  // Cache in every environment: a new client per call opens a new pg pool.
  globalForPrisma.prisma = createDb(env.DATABASE_URL);
  return globalForPrisma.prisma;
}
