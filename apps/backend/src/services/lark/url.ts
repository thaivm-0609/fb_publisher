import { AppError } from "../../utils/api-error.js";

const RAW_TOKEN = /^[a-zA-Z0-9_-]{10,}$/;
const SHEETS_PATH = /\/sheets\/([a-zA-Z0-9_-]+)/i;

function isLarkHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return (
    host === "larksuite.com" ||
    host.endsWith(".larksuite.com") ||
    host === "larkoffice.com" ||
    host.endsWith(".larkoffice.com") ||
    host === "feishu.cn" ||
    host.endsWith(".feishu.cn") ||
    host === "lark.com" ||
    host.endsWith(".lark.com")
  );
}

export function parseSpreadsheetUrl(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) {
    throw new AppError("SHEET_URL_INVALID", "The spreadsheet URL is empty.", 400);
  }

  if (RAW_TOKEN.test(trimmed) && !trimmed.includes("/")) {
    return trimmed;
  }

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new AppError("SHEET_URL_INVALID", "The spreadsheet URL could not be parsed.", 400);
  }

  if (!isLarkHost(url.hostname)) {
    throw new AppError(
      "SHEET_URL_INVALID",
      "The URL must be a Lark/Feishu Sheets link (larksuite.com or feishu.cn).",
      400,
    );
  }

  if (url.pathname.includes("/wiki/")) {
    throw new AppError(
      "SHEET_URL_INVALID",
      "Wiki-hosted tables are not supported yet. Open the spreadsheet and copy the /sheets/... URL.",
      400,
    );
  }

  const match = url.pathname.match(SHEETS_PATH);
  const token = match?.[1];
  if (!token) {
    throw new AppError(
      "SHEET_URL_INVALID",
      "Could not find a spreadsheet token in the Lark URL.",
      400,
    );
  }
  return token;
}
