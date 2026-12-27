import { google } from "googleapis";
import { AppError } from "../../utils/api-error.js";
import { quoteSheetRange } from "./url.js";

export type SpreadsheetMeta = {
  spreadsheetId: string;
  title: string;
};

export type ManagedSheetFields = {
  status: string;
  facebookPostId: string | null;
  publishedAt: string | null;
  errorMessage: string | null;
};

export type GoogleSheetsApi = {
  getSpreadsheet(spreadsheetId: string): Promise<SpreadsheetMeta>;
  readGrid(spreadsheetId: string, sheetName: string): Promise<string[][]>;
  updateManagedRow(
    spreadsheetId: string,
    sheetName: string,
    rowNumber: number,
    fields: ManagedSheetFields,
  ): Promise<void>;
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function googleErrorStatus(err: unknown): number | undefined {
  if (typeof err === "object" && err !== null && "code" in err) {
    const code = (err as { code?: unknown }).code;
    if (typeof code === "number") return code;
    if (typeof code === "string" && /^\d+$/.test(code)) return Number(code);
  }
  return undefined;
}

async function withRetry<T>(fn: () => Promise<T>): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const status = googleErrorStatus(err);
      const retryable = status === 429 || status === 500 || status === 502 || status === 503;
      if (!retryable || attempt === 2) {
        break;
      }
      await sleep(200 * 2 ** attempt);
    }
  }
  throw lastError;
}

function mapGoogleError(err: unknown, fallback: string): never {
  const status = googleErrorStatus(err);
  if (status === 404) {
    throw new AppError("SPREADSHEET_NOT_FOUND", "The spreadsheet was not found.", 404);
  }
  if (status === 403) {
    throw new AppError(
      "GOOGLE_PERMISSION_DENIED",
      "The Google account cannot access this spreadsheet.",
      403,
    );
  }
  if (status === 401) {
    throw new AppError(
      "GOOGLE_NOT_CONNECTED",
      "Google authorization is missing or expired. Reconnect the account.",
      401,
    );
  }
  throw new AppError("GOOGLE_SHEETS_ERROR", fallback, 502);
}

export class LiveGoogleSheetsApi implements GoogleSheetsApi {
  constructor(private readonly getAccessToken: () => Promise<string>) {}

  private async sheets() {
    const token = await this.getAccessToken();
    const auth = new google.auth.OAuth2();
    auth.setCredentials({ access_token: token });
    return google.sheets({ version: "v4", auth });
  }

  async getSpreadsheet(spreadsheetId: string): Promise<SpreadsheetMeta> {
    try {
      const sheets = await this.sheets();
      const res = await withRetry(() =>
        sheets.spreadsheets.get({
          spreadsheetId,
          fields: "spreadsheetId,properties.title",
        }),
      );
      return {
        spreadsheetId: res.data.spreadsheetId ?? spreadsheetId,
        title: res.data.properties?.title ?? spreadsheetId,
      };
    } catch (err) {
      if (err instanceof AppError) throw err;
      mapGoogleError(err, "Failed to read spreadsheet metadata.");
    }
  }

  async readGrid(spreadsheetId: string, sheetName: string): Promise<string[][]> {
    try {
      const sheets = await this.sheets();
      const res = await withRetry(() =>
        sheets.spreadsheets.values.get({
          spreadsheetId,
          range: quoteSheetRange(sheetName, "A:J"),
          valueRenderOption: "FORMATTED_VALUE",
          dateTimeRenderOption: "FORMATTED_STRING",
        }),
      );
      const values = res.data.values ?? [];
      return values.map((row) => row.map((cell) => (cell == null ? "" : String(cell))));
    } catch (err) {
      if (err instanceof AppError) throw err;
      mapGoogleError(err, "Failed to read the worksheet.");
    }
  }

  async updateManagedRow(
    spreadsheetId: string,
    sheetName: string,
    rowNumber: number,
    fields: ManagedSheetFields,
  ): Promise<void> {
    try {
      const sheets = await this.sheets();
      await withRetry(() =>
        sheets.spreadsheets.values.update({
          spreadsheetId,
          range: quoteSheetRange(sheetName, `G${rowNumber}:J${rowNumber}`),
          valueInputOption: "RAW",
          requestBody: {
            values: [
              [
                fields.status,
                fields.facebookPostId ?? "",
                fields.publishedAt ?? "",
                fields.errorMessage ?? "",
              ],
            ],
          },
        }),
      );
    } catch (err) {
      if (err instanceof AppError) throw err;
      mapGoogleError(err, "Failed to update managed columns on the worksheet.");
    }
  }
}

export class InMemoryGoogleSheetsApi implements GoogleSheetsApi {
  readonly grids = new Map<string, { title: string; tabs: Map<string, string[][]> }>();

  seed(spreadsheetId: string, title: string, sheetName: string, rows: string[][]): void {
    const existing = this.grids.get(spreadsheetId) ?? {
      title,
      tabs: new Map<string, string[][]>(),
    };
    existing.title = title;
    existing.tabs.set(sheetName, rows.map((r) => [...r]));
    this.grids.set(spreadsheetId, existing);
  }

  async getSpreadsheet(spreadsheetId: string): Promise<SpreadsheetMeta> {
    const book = this.grids.get(spreadsheetId);
    if (!book) {
      throw new AppError("SPREADSHEET_NOT_FOUND", "The spreadsheet was not found.", 404);
    }
    return { spreadsheetId, title: book.title };
  }

  async readGrid(spreadsheetId: string, sheetName: string): Promise<string[][]> {
    const book = this.grids.get(spreadsheetId);
    if (!book) {
      throw new AppError("SPREADSHEET_NOT_FOUND", "The spreadsheet was not found.", 404);
    }
    const tab = book.tabs.get(sheetName);
    if (!tab) {
      throw new AppError(
        "SHEET_TAB_NOT_FOUND",
        `Worksheet tab '${sheetName}' was not found.`,
        404,
      );
    }
    return tab.map((r) => [...r]);
  }

  async updateManagedRow(
    spreadsheetId: string,
    sheetName: string,
    rowNumber: number,
    fields: ManagedSheetFields,
  ): Promise<void> {
    const tab = this.grids.get(spreadsheetId)?.tabs.get(sheetName);
    if (!tab) {
      throw new AppError("SHEET_TAB_NOT_FOUND", "Worksheet tab was not found.", 404);
    }
    const index = rowNumber - 1;
    const row = tab[index];
    if (!row) {
      throw new AppError("SHEET_ROW_NOT_FOUND", "Row not found for write-back.", 404);
    }
    while (row.length < 10) {
      row.push("");
    }
    row[6] = fields.status;
    row[7] = fields.facebookPostId ?? "";
    row[8] = fields.publishedAt ?? "";
    row[9] = fields.errorMessage ?? "";
  }
}