import { Buffer } from "node:buffer";
import { describe, expect, it } from "vitest";
import {
  signStandardWebhook,
  verifyStandardWebhook,
} from "@/server/signing/standard-webhooks";
import {
  createSourceSchema,
  generateDestinationSecret,
  generateSourceSecret,
} from "@/server/sources/service";

describe("source and destination secret generation and validation", () => {
  it("generates valid signing secrets for each verification scheme", () => {
    const swSecret = generateSourceSecret("STANDARD_WEBHOOKS");
    expect(swSecret).toMatch(/^whsec_[A-Za-z0-9+/]+=*$/);

    const body = Buffer.from('{"ok":true}', "utf8");
    const headers = signStandardWebhook({
      id: "msg_secret_test",
      body,
      secret: swSecret,
    });
    expect(
      verifyStandardWebhook({ headers, body, secret: swSecret }).valid,
    ).toBe(true);

    const ghSecret = generateSourceSecret("GITHUB");
    expect(ghSecret).toMatch(/^[0-9a-f]{64}$/);

    expect(generateSourceSecret("NONE")).toBe("");

    const destSecret = generateDestinationSecret();
    expect(destSecret).toMatch(/^whsec_[A-Za-z0-9+/]+=*$/);
  });

  it("validates source slug format strictly", () => {
    expect(
      createSourceSchema.safeParse({
        name: "Stripe Billing",
        slug: "Stripe-Billing-1",
        scheme: "STANDARD_WEBHOOKS",
      }).success,
    ).toBe(true);

    for (const badSlug of [
      "",
      "has spaces",
      "bad_underscore",
      "-leading-hyphen",
      "trailing-hyphen-",
      "double--hyphen",
      "../escape",
    ]) {
      expect(
        createSourceSchema.safeParse({
          name: "Test",
          slug: badSlug,
          scheme: "STANDARD_WEBHOOKS",
        }).success,
      ).toBe(false);
    }
  });
});
