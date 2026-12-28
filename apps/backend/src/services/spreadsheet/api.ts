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

export type SpreadsheetApi = {
  getSpreadsheet(spreadsheetId: string): Promise<SpreadsheetMeta>;
  readGrid(spreadsheetId: string, sheetName: string): Promise<string[][]>;
  updateManagedRow(
    spreadsheetId: string,
    sheetName: string,
    rowNumber: number,
    fields: ManagedSheetFields,
  ): Promise<void>;
};
