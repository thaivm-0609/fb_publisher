import { defineConfig } from "drizzle-kit";
import path from "node:path";

const dataDir =
  process.env.DATA_DIR ??
  path.join(process.env.LOCALAPPDATA ?? process.cwd(), "FacebookPublisher");

export default defineConfig({
  schema: "./src/database/schema/index.ts",
  out: "./src/database/migrations",
  dialect: "sqlite",
  dbCredentials: {
    url: path.join(dataDir, "app.db"),
  },
});