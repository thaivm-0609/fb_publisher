import { describe, expect, it } from "vitest";
import { calculateContentHash } from "../src/services/google-sheets/content-hash.js";

describe("calculateContentHash", () => {
  it("is stable for the same content", () => {
    const a = calculateContentHash({
      title: "Holiday",
      content: "Hello",
      imageUrl: null,
      scheduledAt: "2026-12-26T08:00:00.000Z",
      publishMode: "local",
    });
    const b = calculateContentHash({
      title: "Holiday",
      content: "Hello",
      imageUrl: null,
      scheduledAt: "2026-12-26T08:00:00.000Z",
      publishMode: "local",
    });
    expect(a).toBe(b);
    expect(a).toMatch(/^[a-f0-9]{64}$/);
  });

  it("changes when content changes", () => {
    const a = calculateContentHash({
      title: null,
      content: "A",
      imageUrl: null,
      scheduledAt: "2026-12-26T08:00:00.000Z",
      publishMode: "local",
    });
    const b = calculateContentHash({
      title: null,
      content: "B",
      imageUrl: null,
      scheduledAt: "2026-12-26T08:00:00.000Z",
      publishMode: "local",
    });
    expect(a).not.toBe(b);
  });
});