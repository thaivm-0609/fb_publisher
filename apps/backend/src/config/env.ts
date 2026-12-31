import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import {
  DEFAULT_API_HOST,
  DEFAULT_API_PORT,
  DEFAULT_LARK_ACCOUNTS_BASE,
  DEFAULT_LARK_OPEN_API_BASE,
  DEFAULT_META_GRAPH_API_VERSION,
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
  EXTENSION_ORIGINS: z.string().optional(),
  LARK_APP_ID: z.string().min(1).optional(),
  LARK_APP_SECRET: z.string().min(1).optional(),
  LARK_REDIRECT_URI: z.string().url().optional(),
  LARK_OPEN_API_BASE: z.string().url().default(DEFAULT_LARK_OPEN_API_BASE),
  LARK_ACCOUNTS_BASE: z.string().url().default(DEFAULT_LARK_ACCOUNTS_BASE),
  META_APP_ID: z.string().min(1).optional(),
  META_APP_SECRET: z.string().min(1).optional(),
  META_REDIRECT_URI: z.string().url().optional(),
  META_GRAPH_API_VERSION: z
    .string()
    .regex(/^v\d+\.\d+$/, "META_GRAPH_API_VERSION must look like v27.0")
    .default(DEFAULT_META_GRAPH_API_VERSION),
  SCHEDULER_INTERVAL_MS: z.coerce.number().int().min(1000).default(12_000),
  SHEET_SYNC_INTERVAL_MS: z.coerce.number().int().min(5000).default(60_000),
  MAX_LOCAL_LATENESS_MINUTES: z.coerce.number().int().min(1).default(1440),
  STALE_SUBMITTING_MS: z.coerce.number().int().min(1000).default(20 * 60_000),
  /** Paths to PEM files — when both exist, backend listens on HTTPS (Meta OAuth redirect). */
  TLS_CERT_PATH: z.string().min(1).optional(),
  TLS_KEY_PATH: z.string().min(1).optional(),
});

export type AppConfig = z.infer<typeof envSchema> & {
  databasePath: string;
  logsDir: string;
  larkRedirectUri: string;
  metaRedirectUri: string;
  tlsCertPath: string | null;
  tlsKeyPath: string | null;
  publicOrigin: string;
};

export function loadConfig(
  env: NodeJS.ProcessEnv = process.env,
): AppConfig {
  const parsed = envSchema.parse(env);
  const databasePath = path.join(parsed.DATA_DIR, "app.db");
  const logsDir = path.join(parsed.DATA_DIR, "logs");

  let tlsCertPath = parsed.TLS_CERT_PATH ? path.resolve(parsed.TLS_CERT_PATH) : null;
  let tlsKeyPath = parsed.TLS_KEY_PATH ? path.resolve(parsed.TLS_KEY_PATH) : null;

  const autoCert = path.join(parsed.DATA_DIR, "certs", "localhost.pem");
  const autoKey = path.join(parsed.DATA_DIR, "certs", "localhost-key.pem");
  if (fs.existsSync(autoCert) && fs.existsSync(autoKey)) {
    const envCertOk = tlsCertPath !== null && fs.existsSync(tlsCertPath);
    const envKeyOk = tlsKeyPath !== null && fs.existsSync(tlsKeyPath);
    if (!envCertOk || !envKeyOk) {
      tlsCertPath = autoCert;
      tlsKeyPath = autoKey;
    }
  }

  const tlsFilesOk =
    tlsCertPath !== null &&
    tlsKeyPath !== null &&
    fs.existsSync(tlsCertPath) &&
    fs.existsSync(tlsKeyPath);
  const tlsEnabled = tlsFilesOk && env.NODE_ENV !== "test";

  // Windows: "localhost" may resolve to ::1 while we bind 127.0.0.1 — keep the same host in URLs/Meta.
  const publicHost = parsed.HOST;
  const scheme = tlsEnabled ? "https" : "http";
  const publicOrigin = `${scheme}://${publicHost}:${parsed.PORT}`;

  const larkRedirectUri =
    parsed.LARK_REDIRECT_URI ?? `${publicOrigin}/api/auth/lark/callback`;
  const metaRedirectUri =
    parsed.META_REDIRECT_URI ?? `${publicOrigin}/api/auth/meta/callback`;

  return {
    ...parsed,
    databasePath,
    logsDir,
    larkRedirectUri,
    metaRedirectUri,
    tlsCertPath,
    tlsKeyPath,
    publicOrigin,
  };
}