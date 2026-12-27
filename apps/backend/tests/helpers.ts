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
import { InMemoryGoogleSheetsApi } from "../src/services/google-sheets/client.js";
import type { GoogleOAuthAdapters } from "../src/services/google-sheets/oauth.js";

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
  omitGoogleClient?: boolean;
  googleOAuthAdapters?: GoogleOAuthAdapters;
  sheetsApi?: InMemoryGoogleSheetsApi;
}) {
  const env: NodeJS.ProcessEnv = {
    NODE_ENV: "test",
    DATA_DIR: options?.dataDir,
    LOG_LEVEL: "silent",
  };
  if (!options?.omitGoogleClient) {
    env.GOOGLE_CLIENT_ID = "test-client-id.apps.googleusercontent.com";
    env.GOOGLE_CLIENT_SECRET = "test-secret";
  }
  const config = loadConfig(env);
  const { sqlite, db } = createDb(config.databasePath);
  migrate(db, { migrationsFolder: resolveMigrationsFolder() });
  const secretStore = new MemorySecretStore();
  const sheetsApi = options?.sheetsApi ?? new InMemoryGoogleSheetsApi();

  const app = await buildApp({
    config,
    sqlite,
    db,
    logger: false,
    secretStore,
    googleSheetsApi: sheetsApi,
    googleOAuthAdapters: options?.googleOAuthAdapters,
  });

  return { app, sqlite, db, config, secretStore, sheetsApi };
}

export function sampleGrid(rows: string[][]): string[][] {
  return [HEADER_ROW, ...rows];
}

export type { AppDatabase };