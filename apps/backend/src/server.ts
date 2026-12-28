import fs from "node:fs";
import { loadProjectEnv } from "./config/load-env.js";
import { loadConfig } from "./config/env.js";

loadProjectEnv();
import { buildApp } from "./app.js";
import { createDb } from "./database/client.js";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { resolveMigrationsFolder } from "./database/migrations-path.js";
import { pairingFilePath, resolvePairingSecret } from "./security/pairing.js";
import { createSecretStore } from "./security/secret-store.js";
import { LiveLarkSheetsApi } from "./services/lark/client.js";
import { createLarkOAuthService } from "./services/lark/oauth.js";
import { LiveMediaDownloader } from "./services/media/downloader.js";
import { LiveMetaGraphClient } from "./services/meta/client.js";
import { createMetaAuthService } from "./services/meta/oauth.js";

async function main(): Promise<void> {
  const config = loadConfig();
  fs.mkdirSync(config.DATA_DIR, { recursive: true });
  fs.mkdirSync(config.logsDir, { recursive: true });

  const { sqlite, db } = createDb(config.databasePath);
  migrate(db, { migrationsFolder: resolveMigrationsFolder() });

  const secretStore = await createSecretStore(config);
  const larkOAuth = createLarkOAuthService(config, db, secretStore);
  const spreadsheetApi = new LiveLarkSheetsApi(
    () => larkOAuth.getAccessToken(),
    config.LARK_OPEN_API_BASE.replace(/\/$/, ""),
  );
  const metaGraph = new LiveMetaGraphClient({
    appId: config.META_APP_ID ?? "",
    appSecret: config.META_APP_SECRET ?? "",
    graphVersion: config.META_GRAPH_API_VERSION,
  });
  const metaAuth = createMetaAuthService(config, db, secretStore, metaGraph);

  const pairingSecret = resolvePairingSecret(config);

  const startedAt = Date.now();
  const { app, workers } = await buildApp({
    config,
    sqlite,
    db,
    startedAt,
    secretStore,
    larkOAuth,
    spreadsheetApi,
    metaGraph,
    metaAuth,
    mediaDownloader: new LiveMediaDownloader(),
    pairingSecret,
  });
  workers.start();
  app.log.info("Scheduler and sheet-sync workers started");
  app.log.info(
    { pairingFile: pairingFilePath(config) },
    "Extension pairing secret is stored in pairing.txt (not logged)",
  );

  try {
    const listenOpts: { host: string; port: number; https?: { key: Buffer; cert: Buffer } } = {
      host: config.HOST,
      port: config.PORT,
    };
    if (config.tlsCertPath && config.tlsKeyPath) {
      if (!fs.existsSync(config.tlsCertPath) || !fs.existsSync(config.tlsKeyPath)) {
        app.log.error(
          { cert: config.tlsCertPath, key: config.tlsKeyPath },
          "TLS_CERT_PATH / TLS_KEY_PATH set but files missing. Run scripts/setup-local-https.ps1",
        );
        process.exit(1);
      }
      listenOpts.https = {
        key: fs.readFileSync(config.tlsKeyPath),
        cert: fs.readFileSync(config.tlsCertPath),
      };
    }
    await app.listen(listenOpts);

    // Also bind ::1 so https://localhost (IPv6) reaches the same server on Windows.
    if (config.HOST === "127.0.0.1") {
      await new Promise<void>((resolve, reject) => {
        const srv = app.server;
        const onError = (err: NodeJS.ErrnoException) => {
          srv.off("error", onError);
          if (err.code === "EADDRINUSE" || err.code === "EADDRNOTAVAIL" || err.code === "EAFNOSUPPORT") {
            app.log.warn({ code: err.code }, "IPv6 loopback (::1) not available; use 127.0.0.1 in the browser");
            resolve();
            return;
          }
          reject(err);
        };
        srv.once("error", onError);
        srv.listen({ port: config.PORT, host: "::1" }, () => {
          srv.off("error", onError);
          app.log.info({ host: "::1", port: config.PORT }, "Also listening on IPv6 loopback (localhost)");
          resolve();
        });
      });
    }

    app.log.info(
      {
        host: config.HOST,
        port: config.PORT,
        origin: config.publicOrigin,
        healthUrl: `${config.publicOrigin}/api/health`,
        tls: Boolean(listenOpts.https),
        dataDir: config.DATA_DIR,
      },
      "Backend listening",
    );
  } catch (err) {
    const error = err as NodeJS.ErrnoException;
    if (error.code === "EADDRINUSE") {
      app.log.error(
        { port: config.PORT },
        `Port ${config.PORT} is already in use. Set PORT to another value or stop the other process.`,
      );
      process.exit(1);
    }
    throw err;
  }

  const shutdown = async (signal: string) => {
    app.log.info({ signal }, "Shutting down");
    workers.stop();
    await app.close();
    sqlite.close();
    process.exit(0);
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});