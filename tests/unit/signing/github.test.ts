import { Buffer } from "node:buffer";
import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { verifyGithubWebhook } from "@/server/signing/github";

const SECRET = "github_webhook_secret_123";
const BODY = Buffer.from(JSON.stringify({ action: "opened", number: 7 }), "utf8");

function githubHeader(body: Uint8Array, secret: string): string {
  const hex = createHmac("sha256", secret).update(body).digest("hex");
  return `sha256=${hex}`;
}

describe("github signature verification", () => {
  it("U8: valid sha256= header passes; missing prefix, bad hex, or wrong length fails", () => {
    const validSig = githubHeader(BODY, SECRET);

    expect(
      verifyGithubWebhook({
        headers: { "x-hub-signature-256": validSig },
        body: BODY,
        secret: SECRET,
      }).valid,
    ).toBe(true);

    // Case-insensitive header lookup via Headers
    expect(
      verifyGithubWebhook({
        headers: new Headers({ "X-Hub-Signature-256": validSig }),
        body: BODY,
        secret: SECRET,
      }).valid,
    ).toBe(true);

    // Missing sha256= prefix
    expect(
      verifyGithubWebhook({
        headers: { "x-hub-signature-256": validSig.slice("sha256=".length) },
        body: BODY,
        secret: SECRET,
      }).valid,
    ).toBe(false);

    // Bad hex characters
    expect(
      verifyGithubWebhook({
        headers: { "x-hub-signature-256": `sha256=${"z".repeat(64)}` },
        body: BODY,
        secret: SECRET,
      }).valid,
    ).toBe(false);

    // Odd-length hex
    expect(
      verifyGithubWebhook({
        headers: { "x-hub-signature-256": "sha256=abc" },
        body: BODY,
        secret: SECRET,
      }).valid,
    ).toBe(false);

    // Valid hex of wrong length (guards timingSafeEqual)
    expect(
      verifyGithubWebhook({
        headers: { "x-hub-signature-256": "sha256=deadbeef" },
        body: BODY,
        secret: SECRET,
      }).valid,
    ).toBe(false);

    // Tampered body
    expect(
      verifyGithubWebhook({
        headers: { "x-hub-signature-256": validSig },
        body: Buffer.from("{}", "utf8"),
        secret: SECRET,
      }).valid,
    ).toBe(false);

    // Missing header
    expect(
      verifyGithubWebhook({
        headers: {},
        body: BODY,
        secret: SECRET,
      }).valid,
    ).toBe(false);
  });
});
