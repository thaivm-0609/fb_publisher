import path from "node:path";
import { fileURLToPath } from "node:url";
import { config as loadDotenv } from "dotenv";

/** Backend chay voi cwd = apps/backend; README dat .env o thu muc goc monorepo. */
export function loadProjectEnv(): void {
  const backendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
  const monorepoRoot = path.resolve(backendRoot, "..", "..");
  loadDotenv({ path: path.join(monorepoRoot, ".env") });
  loadDotenv({ path: path.join(backendRoot, ".env") });
}