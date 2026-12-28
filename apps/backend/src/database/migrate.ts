import fs from "node:fs";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { loadProjectEnv } from "../config/load-env.js";
import { loadConfig } from "../config/env.js";

loadProjectEnv();
import { createDb } from "./client.js";
import { resolveMigrationsFolder } from "./migrations-path.js";

function main(): void {
  const config = loadConfig();
  fs.mkdirSync(config.DATA_DIR, { recursive: true });
  const { sqlite, db } = createDb(config.databasePath);
  migrate(db, { migrationsFolder: resolveMigrationsFolder() });
  sqlite.close();
  console.log(`Migrations applied to ${config.databasePath}`);
}

main();