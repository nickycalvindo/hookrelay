import { describe, expect, it } from "vitest";

describe("sanity", () => {
  it("runs unit tests in strict TypeScript", () => {
    const items = ["hookrelay"];
    expect(items[0]).toBe("hookrelay");
  });
});
