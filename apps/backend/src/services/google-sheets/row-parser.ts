import {
  PUBLISH_MODES,
  SHEET_HEADERS,
  type PublishMode,
} from "@facebook-publisher/shared";
import { AppError } from "../../utils/api-error.js";
import { parseScheduledAt } from "./date-parse.js";

export type NormalizedSheetRow = {
  rowNumber: number;
  postKey: string;
  title: string | null;
  content: string;
  imageUrl: string | null;
  scheduledAt: string;
  publishMode: PublishMode;
};

export type RowParseError = {
  row: number;
  field?: string;
  message: string;
};

function cell(row: string[], index: number): string {
  return (row[index] ?? "").trim();
}

function normalizeHeader(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, "_");
}

export function validateHeaders(headerRow: string[] | undefined): void {
  if (!headerRow || headerRow.length === 0) {
    throw new AppError(
      "SHEET_HEADER_ERROR",
      "The worksheet is empty or missing a header row.",
      400,
    );
  }

  const actual = SHEET_HEADERS.map((_, i) => normalizeHeader(headerRow[i] ?? ""));
  const expected = [...SHEET_HEADERS];
  const mismatch = expected.some((name, i) => actual[i] !== name);
  if (mismatch) {
    throw new AppError(
      "SHEET_HEADER_ERROR",
      "Required column headers are missing or in the wrong order.",
      400,
      { expected, actual },
    );
  }
}

function isPrivateOrLocalHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (host === "localhost" || host === "::1" || host.endsWith(".local")) {
    return true;
  }
  if (host === "127.0.0.1" || host.startsWith("127.")) {
    return true;
  }
  if (host === "0.0.0.0") {
    return true;
  }
  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const a = Number(ipv4[1]);
    const b = Number(ipv4[2]);
    if (a === 10) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
  }
  return false;
}

export function validateImageUrl(raw: string, row: number): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new AppError(
      "SHEET_VALIDATION_ERROR",
      "The image_url value is not a valid URL.",
      400,
      { row, field: "image_url" },
    );
  }
  if (url.protocol !== "https:") {
    throw new AppError(
      "SHEET_VALIDATION_ERROR",
      "The image_url must use HTTPS.",
      400,
      { row, field: "image_url" },
    );
  }
  if (isPrivateOrLocalHost(url.hostname)) {
    throw new AppError(
      "SHEET_VALIDATION_ERROR",
      "The image_url must not point to a private or local address.",
      400,
      { row, field: "image_url" },
    );
  }
  return url.toString();
}

export function parseDataRow(
  values: string[],
  rowNumber: number,
  timezone: string,
): NormalizedSheetRow | "empty" {
  const postKey = cell(values, 0);
  const title = cell(values, 1);
  const content = cell(values, 2);
  const imageUrl = cell(values, 3);
  const scheduledAtRaw = cell(values, 4);
  const publishModeRaw = cell(values, 5).toLowerCase();

  const allEmpty = [postKey, title, content, imageUrl, scheduledAtRaw, publishModeRaw].every(
    (v) => v === "",
  );
  if (allEmpty) {
    return "empty";
  }

  if (!postKey) {
    throw new AppError(
      "SHEET_VALIDATION_ERROR",
      "post_key is required.",
      400,
      { row: rowNumber, field: "post_key" },
    );
  }

  if (!content) {
    throw new AppError(
      "SHEET_VALIDATION_ERROR",
      "content is required.",
      400,
      { row: rowNumber, field: "content" },
    );
  }

  if (!scheduledAtRaw) {
    throw new AppError(
      "SHEET_VALIDATION_ERROR",
      "The scheduled_at value is invalid.",
      400,
      { row: rowNumber, field: "scheduled_at" },
    );
  }

  if (!PUBLISH_MODES.includes(publishModeRaw as PublishMode)) {
    throw new AppError(
      "SHEET_VALIDATION_ERROR",
      "publish_mode must be local or facebook.",
      400,
      { row: rowNumber, field: "publish_mode" },
    );
  }

  const scheduledAt = parseScheduledAt(scheduledAtRaw, timezone, rowNumber);
  const image = imageUrl === "" ? null : validateImageUrl(imageUrl, rowNumber);

  return {
    rowNumber,
    postKey,
    title: title === "" ? null : title,
    content,
    imageUrl: image,
    scheduledAt,
    publishMode: publishModeRaw as PublishMode,
  };
}