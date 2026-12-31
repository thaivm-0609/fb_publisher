import { z } from "zod";
import { postRecordSchema } from "./posts.js";

export const dashboardResponseSchema = z.object({
  larkConnected: z.boolean(),
  metaConnected: z.boolean(),
  pageName: z.string().nullable(),
  lastSyncedAt: z.string().nullable(),
  lastPublishedAt: z.string().nullable(),
  counts: z.object({
    pending: z.number(),
    scheduledOnFacebook: z.number(),
    published: z.number(),
    failed: z.number(),
    unknown: z.number(),
    needsReview: z.number(),
    syncInvalid: z.number(),
  }),
  lastSync: z
    .object({
      status: z.string(),
      totalRows: z.number().nullable(),
      processedRows: z.number().nullable(),
      invalidRows: z.number(),
      errorMessage: z.string().nullable(),
      finishedAt: z.string().nullable(),
    })
    .nullable(),
  upcoming: z.array(postRecordSchema),
});

export const logEntrySchema = z.object({
  id: z.string(),
  at: z.string(),
  kind: z.enum(["sync", "publish"]),
  message: z.string(),
  status: z.string(),
  details: z.array(z.string()),
});

export const settingsSchema = z.object({
  schedulerIntervalMs: z.number().int(),
  sheetSyncIntervalMs: z.number().int(),
  maxLocalLatenessMinutes: z.number().int(),
  defaultTimezone: z.string(),
  defaultPublishMode: z.enum(["local", "facebook"]),
  restartRequiredHint: z.boolean(),
});

export const patchSettingsSchema = z.object({
  schedulerIntervalMs: z.number().int().min(1000).optional(),
  sheetSyncIntervalMs: z.number().int().min(5000).optional(),
  maxLocalLatenessMinutes: z.number().int().min(1).optional(),
  defaultTimezone: z.string().min(1).optional(),
  defaultPublishMode: z.enum(["local", "facebook"]).optional(),
});