import { describe, expect, it } from "vitest";
import {
  DEFAULT_PAGE_SIZE,
  listDeadDeliveriesSchema,
  listEventsSchema,
  MAX_PAGE_SIZE,
} from "@/server/events/queries";

describe("event query input validation", () => {
  it("defaults the page size and coerces limit from a query string", () => {
    expect(listEventsSchema.parse({}).limit).toBe(DEFAULT_PAGE_SIZE);
    expect(listEventsSchema.parse({ limit: "10" }).limit).toBe(10);
    expect(listDeadDeliveriesSchema.parse({ limit: "25" }).limit).toBe(25);
  });

  it("rejects out-of-range or non-integer limits", () => {
    for (const limit of ["0", String(MAX_PAGE_SIZE + 1), "2.5", "abc"]) {
      expect(listEventsSchema.safeParse({ limit }).success).toBe(false);
      expect(listDeadDeliveriesSchema.safeParse({ limit }).success).toBe(false);
    }
  });

  it("accepts known enum filters and rejects unknown ones", () => {
    expect(
      listEventsSchema.safeParse({
        verification: "FAILED",
        deliveryStatus: "DEAD",
      }).success,
    ).toBe(true);
    expect(
      listEventsSchema.safeParse({ verification: "verified" }).success,
    ).toBe(false);
    expect(
      listEventsSchema.safeParse({ deliveryStatus: "FAILED" }).success,
    ).toBe(false);
  });

  it("rejects blank cursor and source IDs", () => {
    expect(listEventsSchema.safeParse({ cursor: "  " }).success).toBe(false);
    expect(listEventsSchema.safeParse({ sourceId: "" }).success).toBe(false);
  });
});
