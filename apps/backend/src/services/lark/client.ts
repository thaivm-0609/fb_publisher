import { AppError } from "../../utils/api-error.js";
import type {
  ManagedSheetFields,
  PlannerConnection,
  ResolvePlannerInput,
  SpreadsheetApi,
  SpreadsheetMeta,
} from "../spreadsheet/api.js";
import { parsePlannerUrl } from "./url.js";

type LarkEnvelope = {
  code?: number;
  msg?: string;
  data?: unknown;
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function cellToString(value: unknown): string {
  if (value == null) {
    return "";
  }
  if (typeof value === "object") {
    if ("text" in value && typeof (value as { text?: unknown }).text === "string") {
      return (value as { text: string }).text;
    }
    if ("link" in value && typeof (value as { link?: unknown }).link === "string") {
      return (value as { link: string }).link;
    }
  }
  return String(value);
}

export class LiveLarkSheetsApi implements SpreadsheetApi {
  constructor(
    private readonly getAccessToken: () => Promise<string>,
    private readonly openApiBase: string,
  ) {}

  private async request<T>(
    method: string,
    path: string,
    body?: unknown,
  ): Promise<T> {
    let lastError: unknown;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const token = await this.getAccessToken();
        const response = await fetch(`${this.openApiBase}${path}`, {
          method,
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json; charset=utf-8",
          },
          body: body === undefined ? undefined : JSON.stringify(body),
        });
        const json = (await response.json()) as LarkEnvelope & T;
        if (response.status === 401 || json.code === 99991663 || json.code === 99991668) {
          throw new AppError(
            "LARK_NOT_CONNECTED",
            "Lark authorization is missing or expired. Reconnect the account.",
            401,
          );
        }
        if (response.status === 403 || json.code === 90303) {
          throw new AppError(
            "LARK_PERMISSION_DENIED",
            "The Lark account cannot access this spreadsheet.",
            403,
          );
        }
        if (response.status === 404 || json.code === 1310214) {
          throw new AppError("SPREADSHEET_NOT_FOUND", "The spreadsheet was not found.", 404);
        }
        if (json.code !== undefined && json.code !== 0) {
          throw new AppError(
            "LARK_SHEETS_ERROR",
            json.msg ? `Lark Sheets error: ${json.msg}` : "Lark Sheets request failed.",
            502,
            { larkCode: json.code },
          );
        }
        const retryable = response.status === 429 || response.status >= 500;
        if (!response.ok && retryable && attempt < 2) {
          await sleep(200 * 2 ** attempt);
          continue;
        }
        if (!response.ok) {
          throw new AppError("LARK_SHEETS_ERROR", "Lark Sheets request failed.", 502, {
            httpStatus: response.status,
          });
        }
        return json;
      } catch (err) {
        lastError = err;
        if (err instanceof AppError) {
          throw err;
        }
        if (attempt === 2) {
          break;
        }
        await sleep(200 * 2 ** attempt);
      }
    }
    if (lastError instanceof AppError) {
      throw lastError;
    }
    throw new AppError("LARK_SHEETS_ERROR", "Failed to call Lark Sheets API.", 502);
  }

  private async resolveSheetId(spreadsheetId: string, sheetName: string): Promise<string> {
    const res = await this.request<{
      data?: { sheets?: Array<{ sheet_id?: string; title?: string }> };
    }>("GET", `/open-apis/sheets/v3/spreadsheets/${encodeURIComponent(spreadsheetId)}/sheets/query`);
    const sheets = res.data?.sheets ?? [];
    const match = sheets.find((s) => s.title === sheetName);
    if (!match?.sheet_id) {
      throw new AppError(
        "SHEET_TAB_NOT_FOUND",
        `Worksheet tab '${sheetName}' was not found.`,
        404,
      );
    }
    return match.sheet_id;
  }

  async resolveConnection(input: ResolvePlannerInput): Promise<PlannerConnection> {
    const parsed = parsePlannerUrl(input.spreadsheetUrl);
    if (parsed.kind !== "sheet") {
      throw new AppError(
        "SHEET_URL_INVALID",
        "This client only accepts Lark Sheets URLs.",
        400,
      );
    }
    const meta = await this.getSpreadsheet(parsed.spreadsheetId);
    await this.readGrid(meta.spreadsheetId, input.sheetName);
    return {
      spreadsheetId: meta.spreadsheetId,
      sheetName: input.sheetName,
      title: meta.title,
    };
  }

  async getSpreadsheet(spreadsheetId: string): Promise<SpreadsheetMeta> {
    const res = await this.request<{
      data?: { spreadsheet?: { title?: string; token?: string } };
    }>("GET", `/open-apis/sheets/v3/spreadsheets/${encodeURIComponent(spreadsheetId)}`);
    return {
      spreadsheetId: res.data?.spreadsheet?.token ?? spreadsheetId,
      title: res.data?.spreadsheet?.title ?? spreadsheetId,
    };
  }

  async readGrid(
    spreadsheetId: string,
    sheetName: string,
    _options?: { timezone?: string },
  ): Promise<string[][]> {
    const sheetId = await this.resolveSheetId(spreadsheetId, sheetName);
    const range = encodeURIComponent(`${sheetId}!A1:J5000`);
    const res = await this.request<{
      valueRange?: { values?: unknown[][] };
      data?: { valueRange?: { values?: unknown[][] } };
    }>(
      "GET",
      `/open-apis/sheets/v2/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${range}?valueRenderOption=ToString&dateTimeRenderOption=FormattedString`,
    );
    const values = res.data?.valueRange?.values ?? res.valueRange?.values ?? [];
    return values.map((row) => (Array.isArray(row) ? row.map(cellToString) : []));
  }

  async updateManagedRow(
    spreadsheetId: string,
    sheetName: string,
    rowNumber: number,
    fields: ManagedSheetFields,
  ): Promise<void> {
    const sheetId = await this.resolveSheetId(spreadsheetId, sheetName);
    await this.request(
      "PUT",
      `/open-apis/sheets/v2/spreadsheets/${encodeURIComponent(spreadsheetId)}/values`,
      {
        valueRange: {
          range: `${sheetId}!G${rowNumber}:J${rowNumber}`,
          values: [
            [
              fields.status,
              fields.facebookPostId ?? "",
              fields.publishedAt ?? "",
              fields.errorMessage ?? "",
            ],
          ],
        },
      },
    );
  }
}
