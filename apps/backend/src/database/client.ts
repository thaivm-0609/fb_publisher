import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { drizzle, type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import * as schema from "./schema/index.js";

export type AppDatabase = BetterSQLite3Database<typeof schema>;

export function openSqlite(databasePath: string): Database.Database {
  fs.mkdirSync(path.dirname(databasePath), { recursive: true });
  const sqlite = new Database(databasePath);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  return sqlite;
}

export function createDb(databasePath: string): {
  sqlite: Database.Database;
  db: AppDatabase;
} {
  const sqlite = openSqlite(databasePath);
  const db = drizzle(sqlite, { schema });
  return { sqlite, db };
}

export function checkDatabaseHealth(sqlite: Database.Database): boolean {
  try {
    sqlite.prepare("SELECT 1").get();
    return true;
  } catch {
    return false;
  }
}