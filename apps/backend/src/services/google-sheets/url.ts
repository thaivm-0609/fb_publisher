import { AppError } from "../../utils/api-error.js";

const ID_IN_PATH = /\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/;
const RAW_ID = /^[a-zA-Z0-9-_]{20,}$/;

export function parseSpreadsheetUrl(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) {
    throw new AppError("SHEET_URL_INVALID", "The spreadsheet URL is empty.", 400);
  }

  if (RAW_ID.test(trimmed) && !trimmed.includes("/")) {
    return trimmed;
  }

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new AppError(
      "SHEET_URL_INVALID",
      "The spreadsheet URL could not be parsed.",
      400,
    );
  }

  const host = url.hostname.toLowerCase();
  if (host !== "docs.google.com" && host !== "sheets.google.com") {
    throw new AppError(
      "SHEET_URL_INVALID",
      "The URL must be a Google Sheets link (docs.google.com).",
      400,
    );
  }

  const match = url.pathname.match(ID_IN_PATH);
  const id = match?.[1];
  if (!id) {
    throw new AppError(
      "SHEET_URL_INVALID",
      "Could not find a spreadsheet ID in the URL.",
      400,
    );
  }
  return id;
}

export function quoteSheetRange(sheetName: string, a1: string): string {
  const escaped = sheetName.replaceAll("'", "''");
  return `'${escaped}'!${a1}`;
}