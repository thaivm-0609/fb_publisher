import { describe, expect, it } from "vitest";
import { AppError } from "../src/utils/api-error.js";
import {
  AmbiguousGraphError,
  DefinitiveGraphError,
  classifyPublishError,
} from "../src/services/meta/errors.js";

describe("classifyPublishError", () => {
  it("treats Graph validation as failed", () => {
    expect(classifyPublishError(new DefinitiveGraphError(400, "100", "Invalid parameter"))).toBe(
      "failed",
    );
  });

  it("treats post-send timeouts as unknown", () => {
    expect(classifyPublishError(new AmbiguousGraphError("timeout"))).toBe("unknown");
  });

  it("treats media/validation AppError as failed (request not sent)", () => {
    expect(
      classifyPublishError(new AppError("MEDIA_URL_BLOCKED", "blocked", 400)),
    ).toBe("failed");
  });
});