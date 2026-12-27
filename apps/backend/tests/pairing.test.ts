import { afterEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { loadConfig } from "../src/config/env.js";
import { createDb } from "../src/database/client.js";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { resolveMigrationsFolder } from "../src/database/migrations-path.js";
import { MemorySecretStore } from "../src/security/secret-store.js";
import { InMemoryGoogleSheetsApi } from "../src/services/google-sheets/client.js";
import { InMemoryMetaGraphClient } from "../src/services/meta/client.js";
import { removeDirs, tempDataDir } from "./helpers.js";

const tempDirs: string[] = [];

afterEach(() => {
  removeDirs(tempDirs);
});

describe("API pairing", () => {
  it("rejects protected routes without the pairing secret", async () => {
    const dataDir = tempDataDir(tempDirs);
    const config = loadConfig({
      NODE_ENV: "development",
      DATA_DIR: dataDir,
      LOG_LEVEL: "silent",
      LOCAL_PAIRING_SECRET: "test-pairing-secret-ok",
    });
    const { sqlite, db } = createDb(config.databasePath);
    migrate(db, { migrationsFolder: resolveMigrationsFolder() });
    const { app } = await buildApp({
      config,
      sqlite,
      db,
      logger: false,
      secretStore: new MemorySecretStore(),
      googleSheetsApi: new InMemoryGoogleSheetsApi(),
      metaGraph: new InMemoryMetaGraphClient(),
      pairingSecret: "test-pairing-secret-ok",
    });

    const denied = await app.inject({ method: "GET", url: "/api/dashboard" });
    expect(denied.statusCode).toBe(401);

    const ok = await app.inject({
      method: "GET",
      url: "/api/dashboard",
      headers: { "x-pairing-secret": "test-pairing-secret-ok" },
    });
    expect(ok.statusCode).toBe(200);

    const health = await app.inject({ method: "GET", url: "/api/health" });
    expect(health.statusCode).toBe(200);

    await app.close();
    sqlite.close();
  });
});