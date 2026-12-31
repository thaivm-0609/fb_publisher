import { describe, expect, it } from "vitest";
import { classifyMediaType, looksLikeVideoUrl } from "../src/services/media/downloader.js";

describe("media classification", () => {
  it("detects video URLs and sniffs mp4 bytes", () => {
    expect(looksLikeVideoUrl("https://cdn.example.com/clip.mp4")).toBe(true);
    expect(looksLikeVideoUrl("https://cdn.example.com/photo.jpg")).toBe(false);

    const mp4 = Buffer.alloc(12);
    mp4.write("ftyp", 4, "ascii");
    mp4.write("isom", 8, "ascii");
    expect(classifyMediaType("application/octet-stream", mp4)).toEqual({
      kind: "video",
      contentType: "video/mp4",
    });
    expect(classifyMediaType("image/jpeg", Buffer.from([0xff, 0xd8, 0xff]))).toEqual({
      kind: "image",
      contentType: "image/jpeg",
    });
  });
});
