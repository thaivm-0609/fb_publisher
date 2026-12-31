import { AppError } from "../../utils/api-error.js";

const RAW_TOKEN = /^[a-zA-Z0-9_-]{10,}$/;
const SHEETS_PATH = /\/sheets\/([a-zA-Z0-9_-]+)/i;
const WIKI_PATH = /\/wiki\/([a-zA-Z0-9_-]+)/i;
const BASE_PATH = /\/base\/([a-zA-Z0-9_-]+)/i;

export type PlannerUrl =
  | { kind: "sheet"; spreadsheetId: string }
  | {
      kind: "wiki";
      nodeToken: string;
      tableId?: string;
      viewId?: string;
    }
  | {
      kind: "base";
      appToken: string;
      tableId?: string;
      viewId?: string;
    };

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

function queryId(url: URL, key: string): string | undefined {
  const value = url.searchParams.get(key)?.trim();
  return value ? value : undefined;
}

export function parsePlannerUrl(input: string): PlannerUrl {
  const trimmed = input.trim();
  if (!trimmed) {
    throw new AppError("SHEET_URL_INVALID", "The spreadsheet URL is empty.", 400);
  }

  if (RAW_TOKEN.test(trimmed) && !trimmed.includes("/")) {
    return { kind: "sheet", spreadsheetId: trimmed };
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
      "The URL must be a Lark/Feishu Sheets, Wiki, or Base link (larksuite.com or feishu.cn).",
      400,
    );
  }

  const wiki = url.pathname.match(WIKI_PATH)?.[1];
  if (wiki) {
    return {
      kind: "wiki",
      nodeToken: wiki,
      tableId: queryId(url, "table"),
      viewId: queryId(url, "view"),
    };
  }

  const base = url.pathname.match(BASE_PATH)?.[1];
  if (base) {
    return {
      kind: "base",
      appToken: base,
      tableId: queryId(url, "table"),
      viewId: queryId(url, "view"),
    };
  }

  const match = url.pathname.match(SHEETS_PATH);
  const token = match?.[1];
  if (!token) {
    throw new AppError(
      "SHEET_URL_INVALID",
      "Could not find a spreadsheet, wiki, or Base token in the Lark URL.",
      400,
    );
  }
  return { kind: "sheet", spreadsheetId: token };
}

export function encodeWikiPlannerId(input: {
  nodeToken: string;
  table: string;
  view: string;
}): string {
  return `wiki:${input.nodeToken}|table:${input.table}|view:${input.view}`;
}

export function encodeBasePlannerId(input: {
  appToken: string;
  table: string;
  view: string;
}): string {
  return `base:${input.appToken}|table:${input.table}|view:${input.view}`;
}

export function parseStoredPlannerId(spreadsheetId: string):
  | { kind: "sheet"; spreadsheetId: string }
  | { kind: "wiki"; nodeToken: string; table: string; view: string }
  | { kind: "base"; appToken: string; table: string; view: string } {
  if (spreadsheetId.startsWith("wiki:")) {
    const match = spreadsheetId.match(/^wiki:([^|]+)\|table:([^|]+)\|view:(.+)$/);
    if (!match?.[1] || !match[2] || !match[3]) {
      throw new AppError("SHEET_URL_INVALID", "Stored Wiki connection is invalid.", 400);
    }
    return { kind: "wiki", nodeToken: match[1], table: match[2], view: match[3] };
  }
  if (spreadsheetId.startsWith("base:")) {
    const match = spreadsheetId.match(/^base:([^|]+)\|table:([^|]+)\|view:(.+)$/);
    if (!match?.[1] || !match[2] || !match[3]) {
      throw new AppError("SHEET_URL_INVALID", "Stored Base connection is invalid.", 400);
    }
    return { kind: "base", appToken: match[1], table: match[2], view: match[3] };
  }
  return { kind: "sheet", spreadsheetId };
}

/** @deprecated Use parsePlannerUrl. Kept for existing sheet-only call sites/tests. */
export function parseSpreadsheetUrl(input: string): string {
  const parsed = parsePlannerUrl(input);
  if (parsed.kind !== "sheet") {
    throw new AppError(
      "SHEET_URL_INVALID",
      "Wiki-hosted tables are not supported yet. Open the spreadsheet and copy the /sheets/... URL.",
      400,
    );
  }
  return parsed.spreadsheetId;
}
