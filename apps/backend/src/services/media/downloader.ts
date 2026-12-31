import { lookup } from "node:dns/promises";
import { AppError } from "../../utils/api-error.js";
import { isPrivateOrLocalHost } from "../../utils/net.js";
import { parseLarkMediaUrl } from "../lark/bitable-fields.js";

const IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/gif",
  "image/webp",
]);

const VIDEO_TYPES = new Set([
  "video/mp4",
  "video/quicktime",
  "video/webm",
  "video/x-msvideo",
  "video/x-m4v",
  "video/mpeg",
  "video/3gpp",
]);

const IMAGE_MAX_BYTES = 8 * 1024 * 1024;
const VIDEO_MAX_BYTES = 512 * 1024 * 1024;
const IMAGE_TIMEOUT_MS = 60_000;
const VIDEO_TIMEOUT_MS = 10 * 60_000;

export type MediaKind = "image" | "video";

export type DownloadedMedia = {
  kind: MediaKind;
  bytes: Buffer;
  contentType: string;
  filename: string;
  finalUrl: string;
};

export type DownloadedImage = DownloadedMedia;

export type MediaDownloader = {
  downloadMedia(url: string): Promise<DownloadedMedia>;
  downloadImage(url: string): Promise<DownloadedMedia>;
};

export class MemoryMediaDownloader implements MediaDownloader {
  failUrls = new Set<string>();

  async downloadMedia(url: string): Promise<DownloadedMedia> {
    if (this.failUrls.has(url)) {
      throw new AppError("MEDIA_DOWNLOAD_FAILED", "The media could not be downloaded.", 400);
    }
    const video = looksLikeVideoUrl(url);
    return {
      kind: video ? "video" : "image",
      bytes: video ? Buffer.from("fake-mp4-bytes") : Buffer.from([0xff, 0xd8, 0xff, 0xd9]),
      contentType: video ? "video/mp4" : "image/jpeg",
      filename: video ? "video.mp4" : "image.jpg",
      finalUrl: url,
    };
  }

  async downloadImage(url: string): Promise<DownloadedMedia> {
    return this.downloadMedia(url);
  }
}

export function looksLikeVideoUrl(raw: string): boolean {
  try {
    const path = new URL(raw).pathname.toLowerCase();
    return /\.(mp4|mov|avi|mkv|webm|m4v)$/.test(path);
  } catch {
    return /\.(mp4|mov|avi|mkv|webm|m4v)(\?|$)/i.test(raw);
  }
}

export function classifyMediaType(
  contentType: string,
  bytes: Buffer,
): { kind: MediaKind; contentType: string } | null {
  const normalized = contentType.split(";")[0]?.trim().toLowerCase() ?? "";
  if (IMAGE_TYPES.has(normalized)) {
    return { kind: "image", contentType: normalized === "image/jpg" ? "image/jpeg" : normalized };
  }
  if (VIDEO_TYPES.has(normalized) || normalized.startsWith("video/")) {
    return { kind: "video", contentType: normalized || "video/mp4" };
  }
  const sniffedImage = sniffImageType(bytes);
  if (sniffedImage) {
    return { kind: "image", contentType: sniffedImage };
  }
  const sniffedVideo = sniffVideoType(bytes);
  if (sniffedVideo) {
    return { kind: "video", contentType: sniffedVideo };
  }
  return null;
}

function filenameFor(kind: MediaKind, contentType: string, url: string): string {
  try {
    const base = new URL(url).pathname.split("/").pop() ?? "";
    if (base && /\.[a-z0-9]+$/i.test(base)) {
      return base;
    }
  } catch {
    /* lark-media URLs are not http */
  }
  if (kind === "video") {
    if (contentType.includes("quicktime")) return "video.mov";
    if (contentType.includes("webm")) return "video.webm";
    return "video.mp4";
  }
  if (contentType.includes("png")) return "image.png";
  if (contentType.includes("gif")) return "image.gif";
  if (contentType.includes("webp")) return "image.webp";
  return "image.jpg";
}

function assertSafeHttpsUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new AppError("MEDIA_URL_INVALID", "The media URL is not valid.", 400);
  }
  if (url.protocol !== "https:") {
    throw new AppError("MEDIA_URL_INVALID", "Media downloads must use HTTPS.", 400);
  }
  if (isPrivateOrLocalHost(url.hostname)) {
    throw new AppError(
      "MEDIA_URL_BLOCKED",
      "The media URL must not point to a private or local address.",
      400,
    );
  }
  return url;
}

async function assertPublicHostname(hostname: string): Promise<void> {
  if (isPrivateOrLocalHost(hostname)) {
    throw new AppError(
      "MEDIA_URL_BLOCKED",
      "The media URL must not point to a private or local address.",
      400,
    );
  }
  const { address } = await lookup(hostname);
  if (isPrivateOrLocalHost(address)) {
    throw new AppError(
      "MEDIA_URL_BLOCKED",
      "The media URL resolved to a private or local address.",
      400,
    );
  }
}

function driveConfirmUrl(current: URL, html: string): string | null {
  const host = current.hostname.toLowerCase();
  if (host !== "drive.google.com" && !host.endsWith(".drive.google.com")) {
    return null;
  }
  const fileId =
    current.searchParams.get("id") ?? current.pathname.match(/\/file\/d\/([^/]+)/)?.[1];
  if (!fileId) {
    return null;
  }
  const confirm =
    html.match(/confirm=([0-9A-Za-z_-]+)/)?.[1] ??
    html.match(/name="confirm"\s+value="([^"]+)"/)?.[1] ??
    "t";
  return `https://drive.google.com/uc?export=download&confirm=${encodeURIComponent(confirm)}&id=${encodeURIComponent(fileId)}`;
}

export class LiveMediaDownloader implements MediaDownloader {
  constructor(
    private readonly options: {
      maxBytes?: number;
      timeoutMs?: number;
      maxRedirects?: number;
    } = {},
    private readonly lark?: {
      getAccessToken: () => Promise<string>;
      openApiBase: string;
    },
  ) {}

  async downloadImage(url: string): Promise<DownloadedMedia> {
    return this.downloadMedia(url);
  }

  async downloadMedia(url: string): Promise<DownloadedMedia> {
    let lastError: unknown;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        return await this.downloadOnce(url);
      } catch (err) {
        lastError = err;
        if (err instanceof AppError) {
          throw err;
        }
        await new Promise((r) => setTimeout(r, 200 * 2 ** attempt));
      }
    }
    throw lastError instanceof Error
      ? lastError
      : new AppError("MEDIA_DOWNLOAD_FAILED", "The media could not be downloaded.", 502);
  }

  private async downloadOnce(startUrl: string): Promise<DownloadedMedia> {
    const larkMedia = parseLarkMediaUrl(startUrl);
    if (larkMedia) {
      return this.downloadLarkMedia(startUrl, larkMedia);
    }
    return this.downloadPublicHttps(startUrl);
  }

  private finishDownload(
    originalUrl: string,
    contentType: string,
    buffer: Buffer,
  ): DownloadedMedia {
    const classified = classifyMediaType(contentType, buffer);
    if (!classified) {
      throw new AppError(
        "MEDIA_UNSUPPORTED",
        "The media content type is not supported.",
        400,
      );
    }
    const maxBytes =
      classified.kind === "video"
        ? (this.options.maxBytes ?? VIDEO_MAX_BYTES)
        : IMAGE_MAX_BYTES;
    if (buffer.byteLength > maxBytes) {
      throw new AppError(
        "MEDIA_TOO_LARGE",
        classified.kind === "video"
          ? "The video exceeds the maximum allowed size."
          : "The image exceeds the maximum allowed size.",
        400,
      );
    }
    return {
      kind: classified.kind,
      bytes: buffer,
      contentType: classified.contentType,
      filename: filenameFor(classified.kind, classified.contentType, originalUrl),
      finalUrl: originalUrl,
    };
  }

  private async downloadLarkMedia(
    originalUrl: string,
    media: {
      fileToken: string;
      tableId: string;
      recordId: string;
      fieldId?: string;
    },
  ): Promise<DownloadedMedia> {
    if (!this.lark) {
      throw new AppError(
        "MEDIA_DOWNLOAD_FAILED",
        "Lark media download is not configured.",
        500,
      );
    }
    const token = await this.lark.getAccessToken();
    const extra =
      media.tableId && media.recordId && media.fieldId
        ? JSON.stringify({
            bitablePerm: {
              tableId: media.tableId,
              attachments: {
                [media.fieldId]: {
                  [media.recordId]: [media.fileToken],
                },
              },
            },
          })
        : undefined;
    const query = extra ? `?extra=${encodeURIComponent(extra)}` : "";
    const downloadUrl = `${this.lark.openApiBase}/open-apis/drive/v1/medias/${encodeURIComponent(media.fileToken)}/download${query}`;
    const maxBytes = this.options.maxBytes ?? VIDEO_MAX_BYTES;
    const timeoutMs = this.options.timeoutMs ?? VIDEO_TIMEOUT_MS;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(downloadUrl, {
        method: "GET",
        signal: controller.signal,
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) {
        throw new AppError(
          "MEDIA_DOWNLOAD_FAILED",
          `The Lark attachment returned HTTP ${response.status}.`,
          400,
        );
      }
      const contentType = (response.headers.get("content-type") ?? "")
        .split(";")[0]
        ?.trim()
        .toLowerCase() ?? "";
      const buffer = Buffer.from(await response.arrayBuffer());
      if (buffer.byteLength > maxBytes) {
        throw new AppError("MEDIA_TOO_LARGE", "The media exceeds the maximum allowed size.", 400);
      }
      return this.finishDownload(originalUrl, contentType, buffer);
    } catch (err) {
      if (err instanceof AppError) {
        throw err;
      }
      if (err instanceof Error && err.name === "AbortError") {
        throw new AppError("MEDIA_DOWNLOAD_FAILED", "Downloading the media timed out.", 504);
      }
      throw new AppError("MEDIA_DOWNLOAD_FAILED", "The media could not be downloaded.", 502);
    } finally {
      clearTimeout(timer);
    }
  }

  private likelyLargeMedia(url: URL): boolean {
    const host = url.hostname.toLowerCase();
    return (
      looksLikeVideoUrl(url.toString()) ||
      host === "drive.google.com" ||
      host.endsWith(".drive.google.com")
    );
  }

  private async downloadPublicHttps(startUrl: string): Promise<DownloadedMedia> {
    const maxRedirects = this.options.maxRedirects ?? 3;
    let current = assertSafeHttpsUrl(startUrl);

    for (let hop = 0; hop <= maxRedirects; hop++) {
      await assertPublicHostname(current.hostname);
      const large = this.likelyLargeMedia(current);
      const timeoutMs = large
        ? (this.options.timeoutMs ?? VIDEO_TIMEOUT_MS)
        : IMAGE_TIMEOUT_MS;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const response = await fetch(current, {
          method: "GET",
          redirect: "manual",
          signal: controller.signal,
          headers: { Accept: "image/*,video/*,*/*" },
        });

        if ([301, 302, 303, 307, 308].includes(response.status)) {
          const location = response.headers.get("location");
          if (!location) {
            throw new AppError(
              "MEDIA_DOWNLOAD_FAILED",
              "The media redirect was missing a Location header.",
              400,
            );
          }
          current = assertSafeHttpsUrl(new URL(location, current).toString());
          continue;
        }

        if (!response.ok) {
          throw new AppError(
            "MEDIA_DOWNLOAD_FAILED",
            `The media URL returned HTTP ${response.status}.`,
            400,
          );
        }

        const contentType = (response.headers.get("content-type") ?? "")
          .split(";")[0]
          ?.trim()
          .toLowerCase() ?? "";
        const videoResponse =
          large || contentType.startsWith("video/") || contentType === "application/octet-stream";
        const length = Number(response.headers.get("content-length") ?? "0");
        const maxBytes = videoResponse
          ? (this.options.maxBytes ?? VIDEO_MAX_BYTES)
          : IMAGE_MAX_BYTES;
        if (length > maxBytes) {
          throw new AppError("MEDIA_TOO_LARGE", "The media exceeds the maximum allowed size.", 400);
        }

        const buffer = Buffer.from(await response.arrayBuffer());
        if (contentType.includes("text/html")) {
          const confirm = driveConfirmUrl(current, buffer.toString("utf8"));
          if (confirm) {
            current = assertSafeHttpsUrl(confirm);
            continue;
          }
        }
        if (buffer.byteLength > maxBytes) {
          throw new AppError("MEDIA_TOO_LARGE", "The media exceeds the maximum allowed size.", 400);
        }
        return this.finishDownload(current.toString(), contentType, buffer);
      } catch (err) {
        if (err instanceof AppError) {
          throw err;
        }
        if (err instanceof Error && err.name === "AbortError") {
          throw new AppError("MEDIA_DOWNLOAD_FAILED", "Downloading the media timed out.", 504);
        }
        throw new AppError("MEDIA_DOWNLOAD_FAILED", "The media could not be downloaded.", 502);
      } finally {
        clearTimeout(timer);
      }
    }

    throw new AppError("MEDIA_DOWNLOAD_FAILED", "Too many redirects while downloading the media.", 400);
  }
}

function sniffImageType(bytes: Buffer): string | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return "image/png";
  }
  if (bytes.length >= 6 && bytes.subarray(0, 3).toString("ascii") === "GIF") {
    return "image/gif";
  }
  if (
    bytes.length >= 12 &&
    bytes.subarray(0, 4).toString("ascii") === "RIFF" &&
    bytes.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "image/webp";
  }
  return null;
}

function sniffVideoType(bytes: Buffer): string | null {
  if (bytes.length >= 12 && bytes.subarray(4, 8).toString("ascii") === "ftyp") {
    const brand = bytes.subarray(8, 12).toString("ascii").toLowerCase();
    if (brand.startsWith("qt")) {
      return "video/quicktime";
    }
    return "video/mp4";
  }
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x1a &&
    bytes[1] === 0x45 &&
    bytes[2] === 0xdf &&
    bytes[3] === 0xa3
  ) {
    return "video/webm";
  }
  if (
    bytes.length >= 12 &&
    bytes.subarray(0, 4).toString("ascii") === "RIFF" &&
    bytes.subarray(8, 12).toString("ascii") === "AVI "
  ) {
    return "video/x-msvideo";
  }
  return null;
}
