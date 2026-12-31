import Fastify from "fastify";
import type Database from "better-sqlite3";
import { ZodError } from "zod";
import type { AppConfig } from "./config/env.js";
import type { AppDatabase } from "./database/client.js";
import { registerLarkAuthRoutes } from "./routes/auth-lark.js";
import { registerMetaAuthRoutes } from "./routes/auth-meta.js";
import { registerHealthRoutes } from "./routes/health.js";
import { registerPageRoutes } from "./routes/pages.js";
import { registerPostRoutes } from "./routes/posts.js";
import { registerSheetRoutes } from "./routes/sheets.js";
import { registerDashboardRoutes } from "./routes/dashboard.js";
import { registerLogRoutes } from "./routes/logs.js";
import { registerSettingsRoutes } from "./routes/settings.js";
import { registerStatusRoutes } from "./routes/status.js";
import { registerApiGuard } from "./security/api-guard.js";
import type { SecretStore } from "./security/secret-store.js";
import {
  createLarkOAuthService,
  type LarkOAuthAdapters,
  type LarkOAuthService,
} from "./services/lark/oauth.js";
import type { SpreadsheetApi } from "./services/spreadsheet/api.js";
import { SyncService } from "./services/spreadsheet/sync-service.js";
import {
  MemoryMediaDownloader,
  type MediaDownloader,
} from "./services/media/downloader.js";
import type { MetaGraphClient } from "./services/meta/client.js";
import { createMetaAuthService, type MetaAuthService } from "./services/meta/oauth.js";
import { FacebookPublisherService } from "./services/publishing/publisher.js";
import { SchedulerService } from "./services/scheduler/scheduler-service.js";
import { AppError, toErrorBody } from "./utils/api-error.js";
import { createWorkerRuntime, type WorkerRuntime } from "./workers/runtime.js";

export type BuildAppOptions = {
  config: AppConfig;
  sqlite: Database.Database;
  db: AppDatabase;
  startedAt?: number;
  logger?: boolean;
  secretStore: SecretStore;
  spreadsheetApi: SpreadsheetApi;
  larkOAuth?: LarkOAuthService;
  larkOAuthAdapters?: LarkOAuthAdapters;
  metaGraph: MetaGraphClient;
  metaAuth?: MetaAuthService;
  mediaDownloader?: MediaDownloader;
  pairingSecret?: string;
  https?: { key: Buffer; cert: Buffer };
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
    ...(options.https ? { https: options.https } : {}),
  });

  if (options.pairingSecret) {
    await registerApiGuard(app, options.config, options.pairingSecret);
  }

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

  const larkOAuth =
    options.larkOAuth ??
    createLarkOAuthService(
      options.config,
      options.db,
      options.secretStore,
      options.larkOAuthAdapters,
    );

  const metaAuth =
    options.metaAuth ??
    createMetaAuthService(options.config, options.db, options.secretStore, options.metaGraph);

  const syncService = new SyncService(
    options.db,
    options.spreadsheetApi,
    options.config.DEFAULT_TIMEZONE,
    {
      getLarkAccount: () => larkOAuth.getProfile(),
      listAccessiblePageNames: async () => {
        const pages = await metaAuth.listAccessiblePages();
        return pages.map((page) => page.pageName);
      },
    },
  );

  const media = options.mediaDownloader ?? new MemoryMediaDownloader();

  const publisher = new FacebookPublisherService(
    options.db,
    options.metaGraph,
    metaAuth,
    options.sqlite,
    media,
    syncService,
  );

  const scheduler = new SchedulerService(options.db, options.sqlite, publisher, {
    maxLatenessMinutes: options.config.MAX_LOCAL_LATENESS_MINUTES,
    staleSubmittingMs: options.config.STALE_SUBMITTING_MS,
  });

  const workers: WorkerRuntime = createWorkerRuntime({
    scheduler,
    syncService,
    schedulerIntervalMs: options.config.SCHEDULER_INTERVAL_MS,
    sheetSyncIntervalMs: options.config.SHEET_SYNC_INTERVAL_MS,
  });

  await registerHealthRoutes(app, {
    sqlite: options.sqlite,
    startedAt,
  });
  await registerStatusRoutes(app, {
    larkOAuth,
    metaAuth,
    workers,
    maxLocalLatenessMinutes: options.config.MAX_LOCAL_LATENESS_MINUTES,
  });
  await registerLarkAuthRoutes(app, { larkOAuth });
  await registerMetaAuthRoutes(app, { metaAuth });
  await registerSheetRoutes(app, { syncService });
  await registerDashboardRoutes(app, {
    db: options.db,
    larkOAuth,
    metaAuth,
  });
  await registerLogRoutes(app, { db: options.db });
  await registerSettingsRoutes(app, { db: options.db, config: options.config });
  await registerPageRoutes(app, { metaAuth });
  await registerPostRoutes(app, { publisher });

  return { app, scheduler, workers, publisher, syncService };
}
