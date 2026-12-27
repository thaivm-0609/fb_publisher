import Fastify from "fastify";
import type Database from "better-sqlite3";
import { ZodError } from "zod";
import type { AppConfig } from "./config/env.js";
import type { AppDatabase } from "./database/client.js";
import { registerGoogleAuthRoutes } from "./routes/auth-google.js";
import { registerHealthRoutes } from "./routes/health.js";
import { registerSheetRoutes } from "./routes/sheets.js";
import type { SecretStore } from "./security/secret-store.js";
import type { GoogleSheetsApi } from "./services/google-sheets/client.js";
import {
  createGoogleOAuthService,
  type GoogleOAuthAdapters,
  type GoogleOAuthService,
} from "./services/google-sheets/oauth.js";
import { SyncService } from "./services/google-sheets/sync-service.js";
import { AppError, toErrorBody } from "./utils/api-error.js";

export type BuildAppOptions = {
  config: AppConfig;
  sqlite: Database.Database;
  db: AppDatabase;
  startedAt?: number;
  logger?: boolean;
  secretStore: SecretStore;
  googleSheetsApi: GoogleSheetsApi;
  googleOAuth?: GoogleOAuthService;
  googleOAuthAdapters?: GoogleOAuthAdapters;
};

export async function buildApp(options: BuildAppOptions) {
  const startedAt = options.startedAt ?? Date.now();

  const app = Fastify({
    logger:
      options.logger !== false
        ? {
            level: options.config.LOG_LEVEL,
          }
        : false,
    bodyLimit: 256 * 1024,
  });

  app.setErrorHandler((err, _request, reply) => {
    if (err instanceof AppError) {
      return reply.status(err.httpStatus).send(toErrorBody(err));
    }
    if (err instanceof ZodError) {
      return reply.status(400).send({
        error: {
          code: "VALIDATION_ERROR",
          message: "The request payload is invalid.",
          details: { issues: err.issues },
        },
      });
    }
    app.log.error({ err }, "Unhandled error");
    return reply.status(500).send({
      error: {
        code: "INTERNAL_ERROR",
        message: "An unexpected error occurred.",
      },
    });
  });

  const googleOAuth =
    options.googleOAuth ??
    createGoogleOAuthService(
      options.config,
      options.db,
      options.secretStore,
      options.googleOAuthAdapters,
    );

  const syncService = new SyncService(
    options.db,
    options.googleSheetsApi,
    options.config.DEFAULT_TIMEZONE,
  );

  await registerHealthRoutes(app, {
    sqlite: options.sqlite,
    startedAt,
  });
  await registerGoogleAuthRoutes(app, { googleOAuth });
  await registerSheetRoutes(app, { syncService });

  return app;
}