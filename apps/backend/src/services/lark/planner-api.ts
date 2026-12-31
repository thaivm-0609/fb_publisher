import { DEFAULT_TIMEZONE } from "@facebook-publisher/shared";
import type {
  ManagedSheetFields,
  PlannerConnection,
  ResolvePlannerInput,
  SpreadsheetApi,
  SpreadsheetMeta,
} from "../spreadsheet/api.js";
import { LiveLarkBitableApi } from "./bitable-client.js";
import { LiveLarkSheetsApi } from "./client.js";
import { parsePlannerUrl, parseStoredPlannerId } from "./url.js";

export class LiveLarkPlannerApi implements SpreadsheetApi {
  private readonly sheets: LiveLarkSheetsApi;
  private readonly bitable: LiveLarkBitableApi;

  constructor(
    getAccessToken: () => Promise<string>,
    openApiBase: string,
  ) {
    this.sheets = new LiveLarkSheetsApi(getAccessToken, openApiBase);
    this.bitable = new LiveLarkBitableApi(getAccessToken, openApiBase);
  }

  async resolveConnection(input: ResolvePlannerInput): Promise<PlannerConnection> {
    const parsed = parsePlannerUrl(input.spreadsheetUrl);
    if (parsed.kind === "sheet") {
      const meta = await this.sheets.getSpreadsheet(parsed.spreadsheetId);
      await this.sheets.readGrid(meta.spreadsheetId, input.sheetName);
      return {
        spreadsheetId: meta.spreadsheetId,
        sheetName: input.sheetName,
        title: meta.title,
      };
    }
    return this.bitable.resolveConnection(input);
  }

  async getSpreadsheet(spreadsheetId: string): Promise<SpreadsheetMeta> {
    const stored = parseStoredPlannerId(spreadsheetId);
    if (stored.kind === "sheet") {
      return this.sheets.getSpreadsheet(spreadsheetId);
    }
    return this.bitable.getSpreadsheet(spreadsheetId);
  }

  async readGrid(
    spreadsheetId: string,
    sheetName: string,
    options?: {
      timezone?: string;
      larkAccount?: { openId?: string | null; name?: string | null; email?: string | null } | null;
      accessiblePageNames?: string[];
    },
  ): Promise<string[][]> {
    const stored = parseStoredPlannerId(spreadsheetId);
    if (stored.kind === "sheet") {
      return this.sheets.readGrid(spreadsheetId, sheetName);
    }
    return this.bitable.readGrid(spreadsheetId, sheetName, {
      timezone: options?.timezone ?? DEFAULT_TIMEZONE,
      larkAccount: options?.larkAccount,
      accessiblePageNames: options?.accessiblePageNames,
    });
  }

  async updateManagedByPostKey(
    spreadsheetId: string,
    postKey: string,
    fields: ManagedSheetFields,
  ): Promise<void> {
    const stored = parseStoredPlannerId(spreadsheetId);
    if (stored.kind === "sheet") {
      return;
    }
    return this.bitable.updateManagedByPostKey(spreadsheetId, postKey, fields);
  }

  async updateManagedRow(
    spreadsheetId: string,
    sheetName: string,
    rowNumber: number,
    fields: ManagedSheetFields,
  ): Promise<void> {
    const stored = parseStoredPlannerId(spreadsheetId);
    if (stored.kind === "sheet") {
      return this.sheets.updateManagedRow(spreadsheetId, sheetName, rowNumber, fields);
    }
    return this.bitable.updateManagedRow(spreadsheetId, sheetName, rowNumber, fields);
  }
}
