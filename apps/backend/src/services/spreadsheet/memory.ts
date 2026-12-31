import { AppError } from "../../utils/api-error.js";
import { parsePlannerUrl } from "../lark/url.js";
import type {
  ManagedSheetFields,
  PlannerConnection,
  ResolvePlannerInput,
  SpreadsheetApi,
  SpreadsheetMeta,
} from "./api.js";

export class InMemorySpreadsheetApi implements SpreadsheetApi {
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

  async resolveConnection(input: ResolvePlannerInput): Promise<PlannerConnection> {
    const parsed = parsePlannerUrl(input.spreadsheetUrl);
    if (parsed.kind !== "sheet") {
      throw new AppError(
        "SHEET_URL_INVALID",
        "In-memory Sheets API only accepts spreadsheet URLs.",
        400,
      );
    }
    const meta = await this.getSpreadsheet(parsed.spreadsheetId);
    await this.readGrid(parsed.spreadsheetId, input.sheetName);
    return {
      spreadsheetId: parsed.spreadsheetId,
      sheetName: input.sheetName,
      title: meta.title,
    };
  }

  async getSpreadsheet(spreadsheetId: string): Promise<SpreadsheetMeta> {
    const book = this.grids.get(spreadsheetId);
    if (!book) {
      throw new AppError("SPREADSHEET_NOT_FOUND", "The spreadsheet was not found.", 404);
    }
    return { spreadsheetId, title: book.title };
  }

  async readGrid(
    spreadsheetId: string,
    sheetName: string,
    _options?: { timezone?: string },
  ): Promise<string[][]> {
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
