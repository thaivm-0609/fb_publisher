import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { SHEET_HEADERS } from "@facebook-publisher/shared";
import { buildApp } from "../src/app.js";
import { loadConfig } from "../src/config/env.js";
import { createDb, type AppDatabase } from "../src/database/client.js";
import { resolveMigrationsFolder } from "../src/database/migrations-path.js";
import { MemorySecretStore } from "../src/security/secret-store.js";
import type { LarkOAuthAdapters } from "../src/services/lark/oauth.js";
import type { SpreadsheetApi } from "../src/services/spreadsheet/api.js";
import { InMemorySpreadsheetApi } from "../src/services/spreadsheet/memory.js";
import { InMemoryMetaGraphClient } from "../src/services/meta/client.js";

export const HEADER_ROW = [...SHEET_HEADERS];

export function tempDataDir(bucket: string[]): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fb-publisher-"));
  bucket.push(dir);
  return dir;
}

export function removeDirs(bucket: string[]): void {
  for (const dir of bucket.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

export async function createTestApp(options?: {
  dataDir: string;
  omitLarkApp?: boolean;
  omitMetaApp?: boolean;
  larkOAuthAdapters?: LarkOAuthAdapters;
  sheetsApi?: SpreadsheetApi;
  metaGraph?: InMemoryMetaGraphClient;
}) {
  const env: NodeJS.ProcessEnv = {
    NODE_ENV: "test",
    DATA_DIR: options?.dataDir,
    LOG_LEVEL: "silent",
  };
  if (!options?.omitLarkApp) {
    env.LARK_APP_ID = "cli_test_app_id";
    env.LARK_APP_SECRET = "test-lark-secret";
  }
  if (!options?.omitMetaApp) {
    env.META_APP_ID = "1234567890";
    env.META_APP_SECRET = "meta-app-secret";
  }
  const config = loadConfig(env);
  const { sqlite, db } = createDb(config.databasePath);
  migrate(db, { migrationsFolder: resolveMigrationsFolder() });
  const secretStore = new MemorySecretStore();
  const sheetsApi = options?.sheetsApi ?? new InMemorySpreadsheetApi();
  const metaGraph = options?.metaGraph ?? new InMemoryMetaGraphClient();

  const { app, scheduler, publisher } = await buildApp({
    config,
    sqlite,
    db,
    logger: false,
    secretStore,
    spreadsheetApi: sheetsApi,
    larkOAuthAdapters: options?.larkOAuthAdapters,
    metaGraph,
  });

  return { app, sqlite, db, config, secretStore, sheetsApi, metaGraph, scheduler, publisher };
}

export function sampleGrid(rows: string[][]): string[][] {
  return [HEADER_ROW, ...rows];
}

export type { AppDatabase };
