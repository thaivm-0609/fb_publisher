import {
  PUBLISH_MODES,
  SHEET_HEADERS,
  type PublishMode,
} from "@facebook-publisher/shared";
import { AppError } from "../../utils/api-error.js";
import { isPrivateOrLocalHost } from "../../utils/net.js";
import { parseScheduledAt } from "./date-parse.js";

export type NormalizedSheetRow = {
  rowNumber: number;
  postKey: string;
  title: string | null;
  content: string;
  imageUrl: string | null;
  scheduledAt: string;
  publishMode: PublishMode;
  targetPageName: string | null;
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

export function validateImageUrl(raw: string, row: number): string {
  if (raw.startsWith("lark-media:")) {
    return raw;
  }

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
  const targetPageName = cell(values, 10);
  const reject = cell(values, 11);

  const allEmpty = [postKey, title, content, imageUrl, scheduledAtRaw, publishModeRaw].every(
    (v) => v === "",
  );
  if (allEmpty) {
    return "empty";
  }

  if (reject) {
    throw new AppError("SHEET_VALIDATION_ERROR", reject, 400, {
      row: rowNumber,
      field: "page",
    });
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
    targetPageName: targetPageName === "" ? null : targetPageName,
  };
}
