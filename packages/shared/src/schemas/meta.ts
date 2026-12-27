import { z } from "zod";

export const metaAuthStartResponseSchema = z.object({
  authorizationUrl: z.string().url(),
});

export const metaAuthStatusSchema = z.object({
  connected: z.boolean(),
  accountId: z.string().nullable(),
  expiresAt: z.string().nullable(),
  scopes: z.array(z.string()),
  graphApiVersion: z.string(),
});

export const accessiblePageSchema = z.object({
  facebookPageId: z.string(),
  pageName: z.string(),
  tasks: z.array(z.string()),
});

export const pageRecordSchema = z.object({
  id: z.number().int(),
  facebookPageId: z.string(),
  pageName: z.string(),
  isActive: z.boolean(),
  tokenExpiresAt: z.string().nullable(),
});

export const pagesResponseSchema = z.object({
  selected: pageRecordSchema.nullable(),
  accessible: z.array(accessiblePageSchema),
});

export const selectPageRequestSchema = z.object({
  facebookPageId: z.string().min(1),
});