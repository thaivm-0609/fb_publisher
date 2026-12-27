import { z } from "zod";
import { POST_STATUSES, PUBLISH_MODES } from "../constants.js";

export const postRecordSchema = z.object({
  id: z.number().int(),
  sheetId: z.number().int(),
  pageId: z.number().int().nullable(),
  postKey: z.string(),
  title: z.string().nullable(),
  content: z.string(),
  imageUrl: z.string().nullable(),
  scheduledAt: z.string(),
  publishMode: z.enum(PUBLISH_MODES),
  status: z.enum(POST_STATUSES),
  facebookPostId: z.string().nullable(),
  facebookScheduledId: z.string().nullable(),
  publishedAt: z.string().nullable(),
  lastError: z.string().nullable(),
});

export const publishResultSchema = z.object({
  post: postRecordSchema,
  attempt: z.object({
    id: z.number().int(),
    attemptNumber: z.number().int(),
    status: z.enum(["started", "success", "failed", "unknown"]),
    facebookObjectId: z.string().nullable(),
    errorCode: z.string().nullable(),
    errorMessage: z.string().nullable(),
  }),
});