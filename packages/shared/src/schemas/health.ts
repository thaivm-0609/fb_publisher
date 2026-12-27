import { z } from "zod";

export const healthResponseSchema = z.object({
  status: z.enum(["ok", "degraded"]),
  version: z.string(),
  database: z.enum(["ok", "error"]),
  uptimeSeconds: z.number().nonnegative(),
  pairingRequired: z.boolean(),
});

export type HealthResponse = z.infer<typeof healthResponseSchema>;

export const workerStatusSchema = z.object({
  name: z.string(),
  running: z.boolean(),
  intervalMs: z.number(),
  lastTickAt: z.string().nullable(),
  lastError: z.string().nullable(),
});

export const statusResponseSchema = z.object({
  googleConnected: z.boolean(),
  metaConnected: z.boolean(),
  pageSelected: z.boolean(),
  scheduler: workerStatusSchema,
  sheetSync: workerStatusSchema,
  maxLocalLatenessMinutes: z.number(),
});