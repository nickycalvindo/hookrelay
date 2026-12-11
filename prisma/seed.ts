import "dotenv/config";
import { randomBytes } from "node:crypto";
import { getDb } from "../src/server/db";

function generateWebhookSecret(): string {
  return `whsec_${randomBytes(24).toString("base64")}`;
}

async function main(): Promise<void> {
  const db = getDb();

  try {
    const source = await db.source.upsert({
      where: { slug: "demo" },
      update: {},
      create: {
        slug: "demo",
        name: "Demo Source",
        scheme: "STANDARD_WEBHOOKS",
        signingSecret: generateWebhookSecret(),
      },
    });

    const demoUrl = "http://localhost:4001/webhook";
    const existingDestination = await db.destination.findFirst({
      where: { sourceId: source.id, url: demoUrl },
    });

    const destination =
      existingDestination ??
      (await db.destination.create({
        data: {
          sourceId: source.id,
          url: demoUrl,
          signingSecret: generateWebhookSecret(),
          enabled: true,
        },
      }));

    console.log(
      `Seeded demo source "${source.slug}" (${source.id}) -> destination ${destination.url} (${destination.id})`,
    );
  } finally {
    await db.$disconnect();
  }
}

main().catch((err: unknown) => {
  console.error("Failed to seed database:", err);
  process.exit(1);
});
