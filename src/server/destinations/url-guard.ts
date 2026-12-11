import { lookup as dnsLookup } from "node:dns/promises";
import { isIP } from "node:net";

export interface ResolvedAddress {
  address: string;
  family: number;
}

export type HostLookupFn = (hostname: string) => Promise<ResolvedAddress[]>;

export interface UrlGuardOptions {
  allowPrivateDestinations?: boolean;
  lookup?: HostLookupFn;
}

export type UrlGuardResult =
  | { ok: true; url: URL; addresses: ResolvedAddress[] }
  | { ok: false; reason: string };

export class SsrfBlockedError extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = "SsrfBlockedError";
  }
}

const ALLOWED_PROTOCOLS = new Set(["http:", "https:"]);
const BLOCKED_HOSTNAME_SUFFIXES = [".localhost", ".local", ".internal"];

function defaultLookup(hostname: string): Promise<ResolvedAddress[]> {
  return dnsLookup(hostname, { all: true, verbatim: true });
}

function parseIpv4ToInt(ip: string): number | null {
  const parts = ip.split(".");
  if (parts.length !== 4) {
    return null;
  }

  let acc = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) {
      return null;
    }
    const octet = Number(part);
    if (octet < 0 || octet > 255) {
      return null;
    }
    acc = (acc * 256) + octet;
  }
  return acc >>> 0;
}

function inIpv4Cidr(ipInt: number, base: number, prefixBits: number): boolean {
  const mask =
    prefixBits === 0 ? 0 : ((0xffffffff << (32 - prefixBits)) >>> 0);
  return ((ipInt & mask) >>> 0) === ((base & mask) >>> 0);
}

function isBlockedIpv4Int(ipInt: number): boolean {
  return (
    inIpv4Cidr(ipInt, 0x00000000, 8) || // 0.0.0.0/8 (this network / unspecified)
    inIpv4Cidr(ipInt, 0x0a000000, 8) || // 10.0.0.0/8 (RFC 1918)
    inIpv4Cidr(ipInt, 0x64400000, 10) || // 100.64.0.0/10 (CGNAT)
    inIpv4Cidr(ipInt, 0x7f000000, 8) || // 127.0.0.0/8 (loopback)
    inIpv4Cidr(ipInt, 0xa9fe0000, 16) || // 169.254.0.0/16 (link-local / cloud metadata)
    inIpv4Cidr(ipInt, 0xac100000, 12) || // 172.16.0.0/12 (RFC 1918)
    inIpv4Cidr(ipInt, 0xc0000000, 24) || // 192.0.0.0/24 (IETF protocol)
    inIpv4Cidr(ipInt, 0xc0000200, 24) || // 192.0.2.0/24 (TEST-NET-1)
    inIpv4Cidr(ipInt, 0xc0a80000, 16) || // 192.168.0.0/16 (RFC 1918)
    inIpv4Cidr(ipInt, 0xc6120000, 15) || // 198.18.0.0/15 (benchmarking)
    inIpv4Cidr(ipInt, 0xc6336400, 24) || // 198.51.100.0/24 (TEST-NET-2)
    inIpv4Cidr(ipInt, 0xcb007100, 24) || // 203.0.113.0/24 (TEST-NET-3)
    inIpv4Cidr(ipInt, 0xe0000000, 4) || // 224.0.0.0/4 (multicast)
    inIpv4Cidr(ipInt, 0xf0000000, 4) // 240.0.0.0/4 (reserved + broadcast)
  );
}

function parseIpv6Groups(rawIp: string): number[] | null {
  const withoutZone = rawIp.split("%")[0] ?? "";
  if (withoutZone.length === 0) {
    return null;
  }

  let normalized = withoutZone;
  const lastColon = normalized.lastIndexOf(":");
  if (lastColon !== -1 && normalized.slice(lastColon + 1).includes(".")) {
    const ipv4Part = normalized.slice(lastColon + 1);
    const ipv4Int = parseIpv4ToInt(ipv4Part);
    if (ipv4Int === null) {
      return null;
    }
    const hi = ((ipv4Int >>> 16) & 0xffff).toString(16);
    const lo = (ipv4Int & 0xffff).toString(16);
    normalized = `${normalized.slice(0, lastColon)}:${hi}:${lo}`;
  }

  const halves = normalized.split("::");
  if (halves.length > 2) {
    return null;
  }

  const parseSection = (section: string): number[] | null => {
    if (section.length === 0) {
      return [];
    }
    const items = section.split(":");
    const out: number[] = [];
    for (const item of items) {
      if (!/^[0-9a-fA-F]{1,4}$/.test(item)) {
        return null;
      }
      out.push(parseInt(item, 16));
    }
    return out;
  };

  if (halves.length === 1) {
    const groups = parseSection(halves[0] ?? "");
    return groups && groups.length === 8 ? groups : null;
  }

  const left = parseSection(halves[0] ?? "");
  const right = parseSection(halves[1] ?? "");
  if (!left || !right) {
    return null;
  }

  const missing = 8 - (left.length + right.length);
  if (missing < 1) {
    return null;
  }

  return [...left, ...new Array<number>(missing).fill(0), ...right];
}

function isBlockedIpv6Groups(g: number[]): boolean {
  const g0 = g[0] ?? 0;
  const g1 = g[1] ?? 0;
  const g2 = g[2] ?? 0;
  const g3 = g[3] ?? 0;
  const g4 = g[4] ?? 0;
  const g5 = g[5] ?? 0;
  const g6 = g[6] ?? 0;
  const g7 = g[7] ?? 0;

  // ::/128 (unspecified) and ::1/128 (loopback)
  if (
    g0 === 0 &&
    g1 === 0 &&
    g2 === 0 &&
    g3 === 0 &&
    g4 === 0 &&
    g5 === 0 &&
    g6 === 0 &&
    (g7 === 0 || g7 === 1)
  ) {
    return true;
  }

  // ::ffff:0:0/96 (IPv4-mapped IPv6)
  if (
    g0 === 0 &&
    g1 === 0 &&
    g2 === 0 &&
    g3 === 0 &&
    g4 === 0 &&
    g5 === 0xffff
  ) {
    const embeddedIpv4 = (((g6 << 16) | g7) >>> 0);
    return isBlockedIpv4Int(embeddedIpv4);
  }

  // ::/96 (deprecated IPv4-compatible IPv6)
  if (
    g0 === 0 &&
    g1 === 0 &&
    g2 === 0 &&
    g3 === 0 &&
    g4 === 0 &&
    g5 === 0
  ) {
    const embeddedIpv4 = (((g6 << 16) | g7) >>> 0);
    return isBlockedIpv4Int(embeddedIpv4);
  }

  // ::ffff:0:0:0/96 (SIIT IPv4-translated)
  if (
    g0 === 0 &&
    g1 === 0 &&
    g2 === 0 &&
    g3 === 0 &&
    g4 === 0xffff &&
    g5 === 0
  ) {
    const embeddedIpv4 = (((g6 << 16) | g7) >>> 0);
    return isBlockedIpv4Int(embeddedIpv4);
  }

  // 64:ff9b::/96 and 64:ff9b:1::/48 (NAT64)
  if (g0 === 0x0064 && g1 === 0xff9b) {
    if (g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0) {
      const embeddedIpv4 = (((g6 << 16) | g7) >>> 0);
      return isBlockedIpv4Int(embeddedIpv4);
    }
    if (g2 === 0x0001) {
      return true;
    }
  }

  // 2002::/16 (6to4 - embeds IPv4 in groups 1 and 2)
  if (g0 === 0x2002) {
    const embeddedIpv4 = (((g1 << 16) | g2) >>> 0);
    return isBlockedIpv4Int(embeddedIpv4);
  }

  // 100::/64 (discard-only)
  if (g0 === 0x0100 && g1 === 0 && g2 === 0 && g3 === 0) {
    return true;
  }

  // 2001:db8::/32 (documentation)
  if (g0 === 0x2001 && g1 === 0x0db8) {
    return true;
  }

  // fc00::/7 (unique local addresses)
  if ((g0 & 0xfe00) === 0xfc00) {
    return true;
  }

  // fe80::/10 (link-local)
  if ((g0 & 0xffc0) === 0xfe80) {
    return true;
  }

  // ff00::/8 (multicast)
  if ((g0 & 0xff00) === 0xff00) {
    return true;
  }

  return false;
}

export function isPrivateIp(ip: string): boolean {
  const trimmed = ip.trim();
  const unbracketed =
    trimmed.startsWith("[") && trimmed.endsWith("]")
      ? trimmed.slice(1, -1)
      : trimmed;

  const ipv4 = parseIpv4ToInt(unbracketed);
  if (ipv4 !== null) {
    return isBlockedIpv4Int(ipv4);
  }

  // Zone-scoped IPv6 addresses are always local/non-public
  if (unbracketed.includes("%")) {
    return true;
  }

  const ipv6 = parseIpv6Groups(unbracketed);
  if (ipv6 !== null) {
    return isBlockedIpv6Groups(ipv6);
  }

  // Fail closed on unparseable IP strings
  return true;
}

function isBlockedHostname(hostname: string): boolean {
  const clean = hostname.toLowerCase().replace(/\.+$/, "");
  if (clean === "localhost") {
    return true;
  }
  return BLOCKED_HOSTNAME_SUFFIXES.some((suffix) => clean.endsWith(suffix));
}

export async function validateDestinationUrl(
  rawUrl: string,
  options: UrlGuardOptions = {},
): Promise<UrlGuardResult> {
  const allowPrivate = options.allowPrivateDestinations ?? false;

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { ok: false, reason: "Destination URL is not a valid URL." };
  }

  if (!ALLOWED_PROTOCOLS.has(parsed.protocol)) {
    return {
      ok: false,
      reason: `Unsupported URL scheme "${parsed.protocol}". Only http: and https: are allowed.`,
    };
  }

  if (parsed.username !== "" || parsed.password !== "") {
    return {
      ok: false,
      reason: "Destination URL must not contain embedded credentials.",
    };
  }

  const rawHost = parsed.hostname;
  if (rawHost.length === 0) {
    return { ok: false, reason: "Destination URL must include a hostname." };
  }

  const unbracketedHost =
    rawHost.startsWith("[") && rawHost.endsWith("]")
      ? rawHost.slice(1, -1)
      : rawHost;

  if (allowPrivate) {
    return { ok: true, url: parsed, addresses: [] };
  }

  const ipFamily = isIP(unbracketedHost);
  if (ipFamily !== 0) {
    if (isPrivateIp(unbracketedHost)) {
      return {
        ok: false,
        reason: `Destination IP "${unbracketedHost}" is in a blocked private or reserved range.`,
      };
    }
    return {
      ok: true,
      url: parsed,
      addresses: [{ address: unbracketedHost, family: ipFamily }],
    };
  }

  if (isBlockedHostname(unbracketedHost)) {
    return {
      ok: false,
      reason: `Destination hostname "${unbracketedHost}" is blocked.`,
    };
  }

  const lookup = options.lookup ?? defaultLookup;
  let addresses: ResolvedAddress[];
  try {
    addresses = await lookup(unbracketedHost);
  } catch {
    return {
      ok: false,
      reason: `Could not resolve destination hostname "${unbracketedHost}".`,
    };
  }

  if (addresses.length === 0) {
    return {
      ok: false,
      reason: `Destination hostname "${unbracketedHost}" resolved to no IP addresses.`,
    };
  }

  for (const record of addresses) {
    if (isPrivateIp(record.address)) {
      return {
        ok: false,
        reason: `Destination hostname "${unbracketedHost}" resolved to blocked address "${record.address}".`,
      };
    }
  }

  return { ok: true, url: parsed, addresses };
}

export async function assertSafeDestinationUrl(
  rawUrl: string,
  options: UrlGuardOptions = {},
): Promise<URL> {
  const result = await validateDestinationUrl(rawUrl, options);
  if (!result.ok) {
    throw new SsrfBlockedError(result.reason);
  }
  return result.url;
}
