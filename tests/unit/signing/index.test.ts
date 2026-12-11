import { Buffer } from "node:buffer";
import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { signStandardWebhook, verifyByScheme } from "@/server/signing";

const FIXED_NOW_MS = 1_700_000_000_000;
const FIXED_CLOCK = () => FIXED_NOW_MS;
const BODY = Buffer.from('{"ok":true}', "utf8");
const STANDARD_SECRET = `whsec_${Buffer.from("0123456789abcdef0123456789abcdef").toString("base64")}`;

describe("verifyByScheme", () => {
  it("U9: NONE scheme returns SKIPPED without checking headers", () => {
    const outcome = verifyByScheme({
      scheme: "NONE",
      headers: {},
      body: BODY,
      secret: "",
    });

    expect(outcome).toEqual({ result: "SKIPPED" });
  });

  it("dispatches STANDARD_WEBHOOKS to VERIFIED or FAILED", () => {
    const signed = signStandardWebhook({
      id: "msg_dispatch_1",
      body: BODY,
      secret: STANDARD_SECRET,
      now: FIXED_CLOCK,
    });

    expect(
      verifyByScheme({
        scheme: "STANDARD_WEBHOOKS",
        headers: { ...signed },
        body: BODY,
        secret: STANDARD_SECRET,
        now: FIXED_CLOCK,
      }),
    ).toEqual({ result: "VERIFIED" });

    const failed = verifyByScheme({
      scheme: "STANDARD_WEBHOOKS",
      headers: {},
      body: BODY,
      secret: STANDARD_SECRET,
      now: FIXED_CLOCK,
    });
    expect(failed.result).toBe("FAILED");
    expect(failed.reason).toBeTruthy();
  });

  it("dispatches GITHUB to VERIFIED or FAILED", () => {
    const secret = "gh_secret";
    const sig = `sha256=${createHmac("sha256", secret).update(BODY).digest("hex")}`;

    expect(
      verifyByScheme({
        scheme: "GITHUB",
        headers: { "x-hub-signature-256": sig },
        body: BODY,
        secret,
      }),
    ).toEqual({ result: "VERIFIED" });

    const failed = verifyByScheme({
      scheme: "GITHUB",
      headers: { "x-hub-signature-256": "sha256=00" },
      body: BODY,
      secret,
    });
    expect(failed.result).toBe("FAILED");
    expect(failed.reason).toBeTruthy();
  });
});
