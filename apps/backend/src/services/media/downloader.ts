import { lookup } from "node:dns/promises";
import { AppError } from "../../utils/api-error.js";
import { isPrivateOrLocalHost } from "../../utils/net.js";

const ALLOWED_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/gif",
  "image/webp",
]);

export type DownloadedImage = {
  bytes: Buffer;
  contentType: string;
  finalUrl: string;
};

export type MediaDownloader = {
  downloadImage(url: string): Promise<DownloadedImage>;
};

export class MemoryMediaDownloader implements MediaDownloader {
  failUrls = new Set<string>();

  async downloadImage(url: string): Promise<DownloadedImage> {
    if (this.failUrls.has(url)) {
      throw new AppError("MEDIA_DOWNLOAD_FAILED", "The image could not be downloaded.", 400);
    }
    return {
      bytes: Buffer.from([0xff, 0xd8, 0xff, 0xd9]),
      contentType: "image/jpeg",
      finalUrl: url,
    };
  }
}

function assertSafeHttpsUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new AppError("MEDIA_URL_INVALID", "The image URL is not valid.", 400);
  }
  if (url.protocol !== "https:") {
    throw new AppError("MEDIA_URL_INVALID", "Image downloads must use HTTPS.", 400);
  }
  if (isPrivateOrLocalHost(url.hostname)) {
    throw new AppError(
      "MEDIA_URL_BLOCKED",
      "The image URL must not point to a private or local address.",
      400,
    );
  }
  return url;
}

async function assertPublicHostname(hostname: string): Promise<void> {
  if (isPrivateOrLocalHost(hostname)) {
    throw new AppError(
      "MEDIA_URL_BLOCKED",
      "The image URL must not point to a private or local address.",
      400,
    );
  }
  const { address } = await lookup(hostname);
  if (isPrivateOrLocalHost(address)) {
    throw new AppError(
      "MEDIA_URL_BLOCKED",
      "The image URL resolved to a private or local address.",
      400,
    );
  }
}

export class LiveMediaDownloader implements MediaDownloader {
  constructor(
    private readonly options: {
      maxBytes?: number;
      timeoutMs?: number;
      maxRedirects?: number;
    } = {},
  ) {}

  async downloadImage(url: string): Promise<DownloadedImage> {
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
      : new AppError("MEDIA_DOWNLOAD_FAILED", "The image could not be downloaded.", 502);
  }

  private async downloadOnce(startUrl: string): Promise<DownloadedImage> {
    const maxBytes = this.options.maxBytes ?? 8 * 1024 * 1024;
    const timeoutMs = this.options.timeoutMs ?? 15_000;
    const maxRedirects = this.options.maxRedirects ?? 3;
    let current = assertSafeHttpsUrl(startUrl);

    for (let hop = 0; hop <= maxRedirects; hop++) {
      await assertPublicHostname(current.hostname);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const response = await fetch(current, {
          method: "GET",
          redirect: "manual",
          signal: controller.signal,
          headers: { Accept: "image/*" },
        });

        if ([301, 302, 303, 307, 308].includes(response.status)) {
          const location = response.headers.get("location");
          if (!location) {
            throw new AppError("MEDIA_DOWNLOAD_FAILED", "The image redirect was missing a Location header.", 400);
          }
          current = assertSafeHttpsUrl(new URL(location, current).toString());
          continue;
        }

        if (!response.ok) {
          throw new AppError(
            "MEDIA_DOWNLOAD_FAILED",
            `The image URL returned HTTP ${response.status}.`,
            400,
          );
        }

        const contentType = (response.headers.get("content-type") ?? "")
          .split(";")[0]
          ?.trim()
          .toLowerCase();
        if (!contentType || !ALLOWED_TYPES.has(contentType)) {
          throw new AppError(
            "MEDIA_UNSUPPORTED",
            "The image content type is not supported.",
            400,
          );
        }

        const length = Number(response.headers.get("content-length") ?? "0");
        if (length > maxBytes) {
          throw new AppError("MEDIA_TOO_LARGE", "The image exceeds the maximum allowed size.", 400);
        }

        const buffer = Buffer.from(await response.arrayBuffer());
        if (buffer.byteLength > maxBytes) {
          throw new AppError("MEDIA_TOO_LARGE", "The image exceeds the maximum allowed size.", 400);
        }
        return { bytes: buffer, contentType, finalUrl: current.toString() };
      } catch (err) {
        if (err instanceof AppError) {
          throw err;
        }
        if (err instanceof Error && err.name === "AbortError") {
          throw new AppError("MEDIA_DOWNLOAD_FAILED", "Downloading the image timed out.", 504);
        }
        throw new AppError("MEDIA_DOWNLOAD_FAILED", "The image could not be downloaded.", 502);
      } finally {
        clearTimeout(timer);
      }
    }

    throw new AppError("MEDIA_DOWNLOAD_FAILED", "Too many redirects while downloading the image.", 400);
  }
}