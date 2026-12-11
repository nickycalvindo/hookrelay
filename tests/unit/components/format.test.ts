import { describe, expect, it } from "vitest";
import {
  formatRelativeTime,
  formatUtcTimestamp,
  truncateId,
} from "@/components/format";

describe("UI formatting helpers", () => {
  it("formats absolute UTC ISO-8601 timestamps", () => {
    const date = new Date("2026-12-11T08:14:03.456Z");
    expect(formatUtcTimestamp(date)).toBe("2026-12-11 08:14:03Z");
  });

  it("formats relative timestamps cleanly", () => {
    const now = Date.UTC(2026, 11, 11, 8, 30, 0);
    expect(formatRelativeTime(new Date(now - 2_000), now)).toBe("just now");
    expect(formatRelativeTime(new Date(now - 35_000), now)).toBe("35s ago");
    expect(formatRelativeTime(new Date(now - 5 * 60_000), now)).toBe("5m ago");
    expect(formatRelativeTime(new Date(now - 3 * 3600_000), now)).toBe(
      "3h ago",
    );
    expect(formatRelativeTime(new Date(now - 2 * 86400_000), now)).toBe(
      "2d ago",
    );
    expect(formatRelativeTime(new Date(now + 45_000), now)).toBe(
      "45s from now",
    );
  });

  it("truncates IDs to 8 characters by default", () => {
    expect(truncateId("cmxil5bny0000fow2b9tiqsb3")).toBe("cmxil5bn");
    expect(truncateId("short")).toBe("short");
  });
});
