import type { FastifyInstance } from "fastify";
import {
  connectSheetRequestSchema,
  sheetRecordSchema,
  syncSheetRequestSchema,
  syncRunResultSchema,
} from "@facebook-publisher/shared";
import type { SyncService } from "../services/google-sheets/sync-service.js";

export async function registerSheetRoutes(
  app: FastifyInstance,
  deps: { syncService: SyncService },
): Promise<void> {
  app.get("/api/sheets", async (_request, reply) => {
    const list = await deps.syncService.listSheets();
    return reply.send(list.map((s) => sheetRecordSchema.parse(s)));
  });

  app.post("/api/sheets/connect", async (request, reply) => {
    const body = connectSheetRequestSchema.parse(request.body);
    const sheet = await deps.syncService.connect(body);
    return reply.status(201).send(sheetRecordSchema.parse(sheet));
  });

  app.post("/api/sheets/sync", async (request, reply) => {
    const body =
      request.body === undefined || request.body === null || request.body === ""
        ? {}
        : syncSheetRequestSchema.parse(request.body);
    const result = await deps.syncService.sync(body.sheetId);
    return reply.send(syncRunResultSchema.parse(result));
  });
}