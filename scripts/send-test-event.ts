import "dotenv/config";
import { createHmac, randomUUID } from "node:crypto";
import { getDb } from "../src/server/db";
import { signStandardWebhook } from "../src/server/signing";

interface CliOptions {
  slug: string;
  baseUrl: string;
  eventType: string;
}

function parseArgs(argv: string[]): CliOptions {
  let slug = "demo";
  let baseUrl = process.env["APP_URL"] ?? "http://localhost:3000";
  let eventType = "test.ping";

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = argv[i + 1];
    if ((arg === "--slug" || arg === "-s") && next) {
      slug = next;
      i += 1;
    } else if ((arg === "--url" || arg === "-u") && next) {
      baseUrl = next.replace(/\/+$/, "");
      i += 1;
    } else if ((arg === "--event" || arg === "-e") && next) {
      eventType = next;
      i += 1;
    }
  }

  return { slug, baseUrl, eventType };
}

async function main(): Promise<void> {
  const { slug, baseUrl, eventType } = parseArgs(process.argv.slice(2));
  const db = getDb();

  try {
    const source = await db.source.findUnique({
      where: { slug },
      select: {
        id: true,
        slug: true,
        scheme: true,
        signingSecret: true,
      },
    });

    if (!source) {
      console.error(`Source with slug "${slug}" was not found in database.`);
      process.exitCode = 1;
      return;
    }

    const messageId = `msg_${randomUUID()}`;
    const payload = Buffer.from(
      JSON.stringify({
        id: messageId,
        type: eventType,
        createdAt: new Date().toISOString(),
        data: { source: source.slug, sample: true },
      }),
      "utf8",
    );

    const headers: Record<string, string> = {
      "content-type": "application/json",
      "user-agent": "hookrelay-send-test-event/1.0",
    };

    if (source.scheme === "STANDARD_WEBHOOKS") {
      Object.assign(
        headers,
        signStandardWebhook({
          id: messageId,
          body: payload,
          secret: source.signingSecret,
        }),
      );
    } else if (source.scheme === "GITHUB") {
      const hex = createHmac("sha256", source.signingSecret)
        .update(payload)
        .digest("hex");
      headers["x-github-delivery"] = messageId;
      headers["x-github-event"] = eventType;
      headers["x-hub-signature-256"] = `sha256=${hex}`;
    } else {
      headers["webhook-id"] = messageId;
    }

    const endpoint = `${baseUrl}/api/ingest/${source.slug}`;
    const response = await fetch(endpoint, {
      method: "POST",
      headers,
      body: Uint8Array.from(payload),
    });

    const responseText = await response.text();
    console.log(`POST ${endpoint} -> ${response.status} ${response.statusText}`);
    console.log(responseText);

    if (!response.ok) {
      process.exitCode = 1;
    }
  } finally {
    await db.$disconnect();
  }
}

main().catch((err: unknown) => {
  console.error("Failed to send test event:", err);
  process.exit(1);
});
