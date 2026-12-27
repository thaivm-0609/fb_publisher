import path from "node:path";
import { z } from "zod";
import {
  DEFAULT_API_HOST,
  DEFAULT_API_PORT,
  DEFAULT_TIMEZONE,
} from "@facebook-publisher/shared";

function defaultDataDir(): string {
  if (process.env.LOCALAPPDATA) {
    return path.join(process.env.LOCALAPPDATA, "FacebookPublisher");
  }
  return path.join(process.cwd(), ".data");
}

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  HOST: z
    .string()
    .default(DEFAULT_API_HOST)
    .refine((h) => h === "127.0.0.1" || h === "localhost", {
      message: "HOST must bind only to localhost (127.0.0.1 or localhost)",
    }),
  PORT: z.coerce.number().int().min(1).max(65535).default(DEFAULT_API_PORT),
  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
    .default("info"),
  DATA_DIR: z.string().min(1).default(defaultDataDir()),
  DEFAULT_TIMEZONE: z.string().min(1).default(DEFAULT_TIMEZONE),
  LOCAL_PAIRING_SECRET: z.string().min(16).optional(),
  GOOGLE_CLIENT_ID: z.string().min(1).optional(),
  GOOGLE_CLIENT_SECRET: z.string().min(1).optional(),
  GOOGLE_REDIRECT_URI: z.string().url().optional(),
});

export type AppConfig = z.infer<typeof envSchema> & {
  databasePath: string;
  logsDir: string;
  googleRedirectUri: string;
};

export function loadConfig(
  env: NodeJS.ProcessEnv = process.env,
): AppConfig {
  const parsed = envSchema.parse(env);
  const databasePath = path.join(parsed.DATA_DIR, "app.db");
  const logsDir = path.join(parsed.DATA_DIR, "logs");
  const googleRedirectUri =
    parsed.GOOGLE_REDIRECT_URI ??
    `http://${parsed.HOST}:${parsed.PORT}/api/auth/google/callback`;
  return {
    ...parsed,
    databasePath,
    logsDir,
    googleRedirectUri,
  };
}