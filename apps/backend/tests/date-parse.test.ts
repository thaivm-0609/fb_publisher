import { describe, expect, it } from "vitest";
import { parseScheduledAt } from "../src/services/google-sheets/date-parse.js";

describe("parseScheduledAt", () => {
  it("converts Asia/Ho_Chi_Minh wall time to UTC", () => {
    const iso = parseScheduledAt("2026-12-26 15:00", "Asia/Ho_Chi_Minh");
    expect(iso).toBe("2026-12-26T08:00:00.000Z");
  });

  it("rejects locale-specific dates", () => {
    expect(() => parseScheduledAt("26/12/2026 15:00", "Asia/Ho_Chi_Minh")).toThrow(
      /invalid/,
    );
  });
});