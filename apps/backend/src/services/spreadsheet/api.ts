export type SpreadsheetMeta = {
  spreadsheetId: string;
  title: string;
};

export type ManagedSheetFields = {
  status: string;
  facebookPostId: string | null;
  publishedAt: string | null;
  errorMessage: string | null;
  postLink?: string | null;
  publisherOpenId?: string | null;
  publisherName?: string | null;
};

export type ResolvePlannerInput = {
  spreadsheetUrl: string;
  sheetName: string;
  viewName?: string;
};

export type PlannerConnection = {
  spreadsheetId: string;
  sheetName: string;
  title: string;
};

export type SpreadsheetApi = {
  resolveConnection(input: ResolvePlannerInput): Promise<PlannerConnection>;
  getSpreadsheet(spreadsheetId: string): Promise<SpreadsheetMeta>;
  readGrid(
    spreadsheetId: string,
    sheetName: string,
    options?: {
      timezone?: string;
      larkAccount?: { openId?: string | null; name?: string | null; email?: string | null } | null;
      accessiblePageNames?: string[];
    },
  ): Promise<string[][]>;
  updateManagedRow(
    spreadsheetId: string,
    sheetName: string,
    rowNumber: number,
    fields: ManagedSheetFields,
  ): Promise<void>;
  updateManagedByPostKey?(
    spreadsheetId: string,
    postKey: string,
    fields: ManagedSheetFields,
  ): Promise<void>;
};
