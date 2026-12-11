import { Buffer } from "node:buffer";
import { describe, expect, it } from "vitest";
import {
  signStandardWebhook,
  verifyStandardWebhook,
} from "@/server/signing/standard-webhooks";

const FIXED_NOW_MS = 1_700_000_000_000;
const FIXED_TIMESTAMP = 1_700_000_000;
const FIXED_CLOCK = () => FIXED_NOW_MS;

const SECRET_A = `whsec_${Buffer.from("0123456789abcdef0123456789abcdef").toString("base64")}`;
const SECRET_B = `whsec_${Buffer.from("fedcba9876543210fedcba9876543210").toString("base64")}`;

const SAMPLE_BODY = Buffer.from(
  JSON.stringify({ event: "order.created", amount: 4200 }),
  "utf8",
);

describe("standard-webhooks signing and verification", () => {
  it("U1: sign then verify round-trips cleanly (Record and Headers, including raw bytes)", () => {
    const rawBytes = new Uint8Array([0x00, 0xff, 0x7b, 0x22, 0x61, 0x22, 0x7d]);
    const signedHeaders = signStandardWebhook({
      id: "msg_roundtrip_1",
      body: rawBytes,
      secret: SECRET_A,
      now: FIXED_CLOCK,
    });

    expect(signedHeaders["webhook-id"]).toBe("msg_roundtrip_1");
    expect(signedHeaders["webhook-timestamp"]).toBe(String(FIXED_TIMESTAMP));
    expect(signedHeaders["webhook-signature"]).toMatch(/^v1,[A-Za-z0-9+/]+=*$/);

    const fromRecord = verifyStandardWebhook({
      headers: { ...signedHeaders },
      body: rawBytes,
      secret: SECRET_A,
      now: FIXED_CLOCK,
    });
    expect(fromRecord.valid).toBe(true);

    const fromHeaders = verifyStandardWebhook({
      headers: new Headers(signedHeaders),
      body: rawBytes,
      secret: SECRET_A,
      now: FIXED_CLOCK,
    });
    expect(fromHeaders.valid).toBe(true);
  });

  it("U2: tampered body fails verification", () => {
    const signedHeaders = signStandardWebhook({
      id: "msg_tamper_1",
      body: SAMPLE_BODY,
      secret: SECRET_A,
      now: FIXED_CLOCK,
    });

    const tamperedBody = Buffer.from(
      JSON.stringify({ event: "order.created", amount: 4201 }),
      "utf8",
    );

    const result = verifyStandardWebhook({
      headers: { ...signedHeaders },
      body: tamperedBody,
      secret: SECRET_A,
      now: FIXED_CLOCK,
    });

    expect(result.valid).toBe(false);
  });

  it("U3: wrong secret fails verification", () => {
    const signedHeaders = signStandardWebhook({
      id: "msg_secret_1",
      body: SAMPLE_BODY,
      secret: SECRET_A,
      now: FIXED_CLOCK,
    });

    const result = verifyStandardWebhook({
      headers: { ...signedHeaders },
      body: SAMPLE_BODY,
      secret: SECRET_B,
      now: FIXED_CLOCK,
    });

    expect(result.valid).toBe(false);
  });

  it("U4: enforces +-5 min timestamp tolerance with injected clock", () => {
    const signAt = (ts: number) =>
      signStandardWebhook({
        id: "msg_clock_1",
        body: SAMPLE_BODY,
        secret: SECRET_A,
        timestamp: ts,
      });

    // Exact boundaries (+-300s) are valid
    expect(
      verifyStandardWebhook({
        headers: { ...signAt(FIXED_TIMESTAMP - 300) },
        body: SAMPLE_BODY,
        secret: SECRET_A,
        now: FIXED_CLOCK,
      }).valid,
    ).toBe(true);

    expect(
      verifyStandardWebhook({
        headers: { ...signAt(FIXED_TIMESTAMP + 300) },
        body: SAMPLE_BODY,
        secret: SECRET_A,
        now: FIXED_CLOCK,
      }).valid,
    ).toBe(true);

    // Just outside boundaries (+-301s) are invalid
    expect(
      verifyStandardWebhook({
        headers: { ...signAt(FIXED_TIMESTAMP - 301) },
        body: SAMPLE_BODY,
        secret: SECRET_A,
        now: FIXED_CLOCK,
      }).valid,
    ).toBe(false);

    expect(
      verifyStandardWebhook({
        headers: { ...signAt(FIXED_TIMESTAMP + 301) },
        body: SAMPLE_BODY,
        secret: SECRET_A,
        now: FIXED_CLOCK,
      }).valid,
    ).toBe(false);
  });

  it("U5: accepts space-separated multiple signatures if any matches", () => {
    const sigA = signStandardWebhook({
      id: "msg_rotate_1",
      body: SAMPLE_BODY,
      secret: SECRET_A,
      now: FIXED_CLOCK,
    });
    const sigB = signStandardWebhook({
      id: "msg_rotate_1",
      body: SAMPLE_BODY,
      secret: SECRET_B,
      now: FIXED_CLOCK,
    });

    const combinedHeader = `${sigA["webhook-signature"]} ${sigB["webhook-signature"]}`;

    expect(
      verifyStandardWebhook({
        headers: {
          "webhook-id": "msg_rotate_1",
          "webhook-timestamp": String(FIXED_TIMESTAMP),
          "webhook-signature": combinedHeader,
        },
        body: SAMPLE_BODY,
        secret: SECRET_B,
        now: FIXED_CLOCK,
      }).valid,
    ).toBe(true);

    expect(
      verifyStandardWebhook({
        headers: {
          "webhook-id": "msg_rotate_1",
          "webhook-timestamp": String(FIXED_TIMESTAMP),
          "webhook-signature": `v2,invalid ${sigA["webhook-signature"]} v1,AAAA`,
        },
        body: SAMPLE_BODY,
        secret: SECRET_A,
        now: FIXED_CLOCK,
      }).valid,
    ).toBe(true);
  });

  it("U6: malformed headers, missing headers, or non-v1 versions fail without throwing", () => {
    const validHeaders = signStandardWebhook({
      id: "msg_malformed_1",
      body: SAMPLE_BODY,
      secret: SECRET_A,
      now: FIXED_CLOCK,
    });
    const validSigBody = validHeaders["webhook-signature"].slice(3);

    const cases: Array<Record<string, string | undefined>> = [
      {},
      {
        "webhook-id": "msg_malformed_1",
        "webhook-timestamp": String(FIXED_TIMESTAMP),
      },
      {
        "webhook-id": "msg_malformed_1",
        "webhook-signature": validHeaders["webhook-signature"],
      },
      {
        "webhook-timestamp": String(FIXED_TIMESTAMP),
        "webhook-signature": validHeaders["webhook-signature"],
      },
      {
        "webhook-id": "msg_malformed_1",
        "webhook-timestamp": "not-a-timestamp",
        "webhook-signature": validHeaders["webhook-signature"],
      },
      {
        "webhook-id": "msg_malformed_1",
        "webhook-timestamp": `${FIXED_TIMESTAMP}.5`,
        "webhook-signature": validHeaders["webhook-signature"],
      },
      {
        "webhook-id": "msg_malformed_1",
        "webhook-timestamp": String(FIXED_TIMESTAMP),
        "webhook-signature": "garbage-no-comma",
      },
      {
        "webhook-id": "msg_malformed_1",
        "webhook-timestamp": String(FIXED_TIMESTAMP),
        "webhook-signature": `v2,${validSigBody}`,
      },
      {
        "webhook-id": "msg_malformed_1",
        "webhook-timestamp": String(FIXED_TIMESTAMP),
        "webhook-signature": `v1a,${validSigBody}`,
      },
      {
        "webhook-id": "msg_malformed_1",
        "webhook-timestamp": String(FIXED_TIMESTAMP),
        "webhook-signature": "v1,!!!not_base64!!!",
      },
    ];

    for (const headers of cases) {
      const result = verifyStandardWebhook({
        headers,
        body: SAMPLE_BODY,
        secret: SECRET_A,
        now: FIXED_CLOCK,
      });
      expect(result.valid).toBe(false);
    }
  });

  it("U7: signatures of different byte lengths fail cleanly without throwing", () => {
    const shortSig = Buffer.from("short").toString("base64");
    const longSig = Buffer.alloc(64, 0xab).toString("base64");

    for (const sig of [shortSig, longSig]) {
      const result = verifyStandardWebhook({
        headers: {
          "webhook-id": "msg_len_1",
          "webhook-timestamp": String(FIXED_TIMESTAMP),
          "webhook-signature": `v1,${sig}`,
        },
        body: SAMPLE_BODY,
        secret: SECRET_A,
        now: FIXED_CLOCK,
      });
      expect(result.valid).toBe(false);
    }
  });
});
