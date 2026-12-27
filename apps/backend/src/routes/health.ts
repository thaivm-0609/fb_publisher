import type { FastifyInstance } from "fastify";
import type Database from "better-sqlite3";
import { healthResponseSchema } from "@facebook-publisher/shared";
import { checkDatabaseHealth } from "../database/client.js";

const PACKAGE_VERSION = "0.1.0";

export async function registerHealthRoutes(
  app: FastifyInstance,
  deps: { sqlite: Database.Database; startedAt: number },
): Promise<void> {
  app.get("/api/health", async (_request, reply) => {
    const dbOk = checkDatabaseHealth(deps.sqlite);
    const body = healthResponseSchema.parse({
      status: dbOk ? "ok" : "degraded",
      version: PACKAGE_VERSION,
      database: dbOk ? "ok" : "error",
      uptimeSeconds: Math.floor((Date.now() - deps.startedAt) / 1000),
      pairingRequired: true,
    });

    if (!dbOk) {
      return reply.status(503).send(body);
    }

    return reply.status(200).send(body);
  });
}