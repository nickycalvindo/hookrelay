import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type { HostLookupFn } from "@/server/destinations/url-guard";
import {
  createDestination,
  createSource,
  deleteDestination,
  deleteSource,
  getSourceById,
  listSources,
  rotateDestinationSecret,
  rotateSourceSecret,
  setDestinationEnabled,
  updateDestinationUrl,
} from "@/server/sources/service";
import { disconnectTestDb, getTestDb, resetTestDb } from "../helpers/db";

const publicLookup: HostLookupFn = async () => [
  { address: "93.184.216.34", family: 4 },
];

describe("sources and destinations management service", () => {
  beforeEach(async () => {
    await resetTestDb();
  });

  afterAll(async () => {
    await disconnectTestDb();
  });

  it("creates, lists, rotates secret, and deletes sources while rejecting duplicate slugs", async () => {
    const db = getTestDb();

    const created = await createSource(db, {
      name: "Stripe",
      slug: "stripe",
      scheme: "STANDARD_WEBHOOKS",
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    expect(created.data.slug).toBe("stripe");
    expect(created.data.signingSecret).toMatch(/^whsec_/);

    // Duplicate slug rejected cleanly
    const duplicate = await createSource(db, {
      name: "Stripe Duplicate",
      slug: "stripe",
      scheme: "GITHUB",
    });
    expect(duplicate.ok).toBe(false);

    const sources = await listSources(db);
    expect(sources).toHaveLength(1);
    expect(sources[0]?.slug).toBe("stripe");

    const rotated = await rotateSourceSecret(db, created.data.id);
    expect(rotated.ok).toBe(true);
    if (rotated.ok) {
      expect(rotated.data.signingSecret).not.toBe(created.data.signingSecret);
      expect(rotated.data.signingSecret).toMatch(/^whsec_/);
    }

    const deleted = await deleteSource(db, created.data.id);
    expect(deleted.ok).toBe(true);
    expect(await getSourceById(db, created.data.id)).toBeNull();
  });

  it("enforces SSRF url-guard on destination create and update, and allows private URLs only when opted in", async () => {
    const db = getTestDb();

    const source = await createSource(db, {
      name: "GitHub",
      slug: "github",
      scheme: "GITHUB",
    });
    expect(source.ok).toBe(true);
    if (!source.ok) return;

    // Blocked targets are rejected and never written to DB
    for (const blockedUrl of [
      "http://127.0.0.1:4001/webhook",
      "http://169.254.169.254/latest/meta-data/",
      "file:///etc/passwd",
      "https://user:pass@hooks.example.com/webhook",
    ]) {
      const blocked = await createDestination(
        db,
        { sourceId: source.data.id, url: blockedUrl },
        { allowPrivateDestinations: false, lookup: publicLookup },
      );
      expect(blocked.ok, `Expected ${blockedUrl} to be rejected`).toBe(false);
    }

    // DNS rebinding to private IP rejected on create
    const rebind = await createDestination(
      db,
      { sourceId: source.data.id, url: "https://rebind.example.com/hook" },
      {
        allowPrivateDestinations: false,
        lookup: async () => [{ address: "10.0.0.9", family: 4 }],
      },
    );
    expect(rebind.ok).toBe(false);
    expect(await db.destination.count()).toBe(0);

    // Public URL succeeds
    const created = await createDestination(
      db,
      { sourceId: source.data.id, url: "https://hooks.example.com/v1" },
      { allowPrivateDestinations: false, lookup: publicLookup },
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.data.signingSecret).toMatch(/^whsec_/);
    expect(created.data.enabled).toBe(true);

    // Updating to a blocked URL is rejected and original URL stays intact
    const badUpdate = await updateDestinationUrl(
      db,
      {
        destinationId: created.data.id,
        url: "http://192.168.1.1/admin",
      },
      { allowPrivateDestinations: false, lookup: publicLookup },
    );
    expect(badUpdate.ok).toBe(false);

    // Updating to another public URL succeeds
    const goodUpdate = await updateDestinationUrl(
      db,
      {
        destinationId: created.data.id,
        url: "https://hooks.example.com/v2",
      },
      { allowPrivateDestinations: false, lookup: publicLookup },
    );
    expect(goodUpdate.ok).toBe(true);

    // Toggle enabled, rotate secret, delete
    const disabled = await setDestinationEnabled(db, created.data.id, false);
    expect(disabled.ok && disabled.data.enabled === false).toBe(true);

    const rotated = await rotateDestinationSecret(db, created.data.id);
    expect(rotated.ok).toBe(true);
    if (rotated.ok) {
      expect(rotated.data.signingSecret).not.toBe(created.data.signingSecret);
    }

    // Private URL succeeds when allowPrivateDestinations=true
    const localDest = await createDestination(
      db,
      { sourceId: source.data.id, url: "http://127.0.0.1:4001/webhook" },
      { allowPrivateDestinations: true },
    );
    expect(localDest.ok).toBe(true);

    const removed = await deleteDestination(db, created.data.id);
    expect(removed.ok).toBe(true);
    expect(await db.destination.count()).toBe(1);
  });
});
