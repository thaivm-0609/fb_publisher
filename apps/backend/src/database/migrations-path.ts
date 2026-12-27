import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export function resolveMigrationsFolder(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.join(here, "migrations"),
    // Compiled output lives in dist/database/; migrations stay in src/database/migrations.
    path.join(here, "..", "..", "src", "database", "migrations"),
  ];

  for (const folder of candidates) {
    const journal = path.join(folder, "meta", "_journal.json");
    if (fs.existsSync(journal)) {
      return folder;
    }
  }

  throw new Error(
    "Drizzle migrations folder not found. Run pnpm db:generate from the repository root.",
  );
}