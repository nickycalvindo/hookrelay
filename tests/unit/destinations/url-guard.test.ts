import { describe, expect, it } from "vitest";
import {
  assertSafeDestinationUrl,
  type HostLookupFn,
  isPrivateIp,
  SsrfBlockedError,
  validateDestinationUrl,
} from "@/server/destinations/url-guard";

const publicLookup: HostLookupFn = async () => [
  { address: "93.184.216.34", family: 4 },
  { address: "2606:2800:220:1:248:1893:25c8:1946", family: 6 },
];

describe("destination SSRF url-guard", () => {
  it("U18: rejects loopback, private, link-local, metadata, and IPv4-mapped IPv6 addresses", async () => {
    const blockedUrls = [
      "http://127.0.0.1/hook",
      "http://localhost/hook",
      "http://localhost./hook",
      "http://api.localhost/hook",
      "http://[::1]/hook",
      "http://10.0.0.5/hook",
      "http://172.16.0.1/hook",
      "http://172.31.255.254/hook",
      "http://192.168.1.1/hook",
      "http://169.254.169.254/latest/meta-data/",
      "http://[::ffff:127.0.0.1]/hook",
      "http://[::ffff:169.254.169.254]/hook",
      "http://[fe80::1]/hook",
      "http://[fc00::1]/hook",
      "http://[fd12:3456:789a::1]/hook",
      "http://0.0.0.0/hook",
      "http://100.64.0.1/hook",
      "http://2130706433/hook",
      "http://0x7f000001/hook",
    ];

    for (const url of blockedUrls) {
      const result = await validateDestinationUrl(url, {
        lookup: publicLookup,
      });
      expect(result.ok, `Expected ${url} to be blocked`).toBe(false);
    }

    expect(isPrivateIp("127.0.0.1")).toBe(true);
    expect(isPrivateIp("::1")).toBe(true);
    expect(isPrivateIp("::ffff:127.0.0.1")).toBe(true);
    expect(isPrivateIp("93.184.216.34")).toBe(false);
    expect(isPrivateIp("2606:2800:220:1:248:1893:25c8:1946")).toBe(false);
  });

  it("U19: rejects file:, ftp:, and gopher: schemes", async () => {
    const blockedSchemes = [
      "file:///etc/passwd",
      "ftp://example.com/hook",
      "gopher://example.com:70/1",
    ];

    for (const url of blockedSchemes) {
      const result = await validateDestinationUrl(url, {
        lookup: publicLookup,
      });
      expect(result.ok).toBe(false);

      // Disallowed schemes stay blocked even when private destinations are enabled
      const resultWithPrivate = await validateDestinationUrl(url, {
        allowPrivateDestinations: true,
        lookup: publicLookup,
      });
      expect(resultWithPrivate.ok).toBe(false);
    }
  });

  it("U20: rejects URLs containing embedded credentials", async () => {
    for (const url of [
      "https://user:pass@example.com/hook",
      "https://user@example.com/hook",
      "https://:pass@example.com/hook",
    ]) {
      const result = await validateDestinationUrl(url, {
        lookup: publicLookup,
      });
      expect(result.ok).toBe(false);

      const resultWithPrivate = await validateDestinationUrl(url, {
        allowPrivateDestinations: true,
        lookup: publicLookup,
      });
      expect(resultWithPrivate.ok).toBe(false);
    }
  });

  it("U21: accepts public https URLs using injected DNS resolver", async () => {
    const result = await validateDestinationUrl(
      "https://hooks.example.com/webhook",
      { lookup: publicLookup },
    );

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.url.hostname).toBe("hooks.example.com");
      expect(result.addresses).toHaveLength(2);
    }

    const literalPublic = await validateDestinationUrl("https://1.1.1.1/hook");
    expect(literalPublic.ok).toBe(true);
  });

  it("U22: rejects hostnames that resolve to any private IP (DNS rebinding)", async () => {
    const privateLookup: HostLookupFn = async () => [
      { address: "10.0.0.42", family: 4 },
    ];
    const mixedLookup: HostLookupFn = async () => [
      { address: "93.184.216.34", family: 4 },
      { address: "169.254.169.254", family: 4 },
    ];
    const ipv6PrivateLookup: HostLookupFn = async () => [
      { address: "::ffff:127.0.0.1", family: 6 },
    ];
    const failingLookup: HostLookupFn = async () => {
      throw new Error("ENOTFOUND");
    };

    for (const lookup of [
      privateLookup,
      mixedLookup,
      ipv6PrivateLookup,
      failingLookup,
    ]) {
      const result = await validateDestinationUrl(
        "https://rebind.attacker.example/hook",
        { lookup },
      );
      expect(result.ok).toBe(false);
    }

    await expect(
      assertSafeDestinationUrl("https://rebind.attacker.example/hook", {
        lookup: privateLookup,
      }),
    ).rejects.toBeInstanceOf(SsrfBlockedError);
  });

  it("U23: allowPrivateDestinations=true permits private and local addresses", async () => {
    const localUrls = [
      "http://127.0.0.1:4001/webhook",
      "http://localhost:4001/webhook",
      "http://[::1]:4001/webhook",
      "http://10.0.0.5/webhook",
      "http://demo-receiver:4001/webhook",
    ];

    for (const url of localUrls) {
      const result = await validateDestinationUrl(url, {
        allowPrivateDestinations: true,
      });
      expect(result.ok, `Expected ${url} to be allowed`).toBe(true);
    }
  });
});
