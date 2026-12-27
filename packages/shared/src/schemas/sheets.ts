import { z } from "zod";
import { DEFAULT_SHEET_TAB_NAME, POST_STATUSES, PUBLISH_MODES } from "../constants.js";

export const connectSheetRequestSchema = z.object({
  spreadsheetUrl: z.string().min(1),
  sheetName: z.string().min(1).default(DEFAULT_SHEET_TAB_NAME),
  timezone: z.string().min(1).optional(),
});

export type ConnectSheetRequest = z.infer<typeof connectSheetRequestSchema>;

export const syncSheetRequestSchema = z.object({
  sheetId: z.number().int().positive().optional(),
});

export type SyncSheetRequest = z.infer<typeof syncSheetRequestSchema>;

export const sheetRecordSchema = z.object({
  id: z.number().int(),
  spreadsheetId: z.string(),
  sheetName: z.string(),
  timezone: z.string(),
  isActive: z.boolean(),
  lastSyncedAt: z.string().nullable(),
});

export type SheetRecord = z.infer<typeof sheetRecordSchema>;

export const syncRunResultSchema = z.object({
  id: z.number().int(),
  sheetId: z.number().int(),
  status: z.enum(["running", "success", "partial", "failed"]),
  totalRows: z.number().int().nullable(),
  processedRows: z.number().int().nullable(),
  skippedRows: z.number().int(),
  invalidRows: z.number().int(),
  startedAt: z.string(),
  finishedAt: z.string().nullable(),
  errorMessage: z.string().nullable(),
  rowErrors: z.array(
    z.object({
      row: z.number().int(),
      field: z.string().optional(),
      message: z.string(),
    }),
  ),
});

export type SyncRunResult = z.infer<typeof syncRunResultSchema>;

export const googleAuthStartResponseSchema = z.object({
  authorizationUrl: z.string().url(),
});

export const googleAuthStatusSchema = z.object({
  connected: z.boolean(),
  accountId: z.string().nullable(),
  expiresAt: z.string().nullable(),
});

export const publishModeSchema = z.enum(PUBLISH_MODES);
export const postStatusSchema = z.enum(POST_STATUSES);