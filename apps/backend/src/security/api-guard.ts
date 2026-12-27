import type { FastifyInstance, FastifyRequest } from "fastify";
import cors from "@fastify/cors";
import type { AppConfig } from "../config/env.js";
import { AppError } from "../utils/api-error.js";

const PAIRING_HEADER = "x-pairing-secret";

const OPEN_PATHS = new Set([
  "/api/health",
  "/api/auth/google/callback",
  "/api/auth/meta/callback",
]);

function isOpenPath(url: string): boolean {
  const pathOnly = url.split("?")[0] ?? url;
  return OPEN_PATHS.has(pathOnly);
}

function originAllowed(origin: string | undefined, config: AppConfig): boolean {
  if (!origin) {
    return true;
  }
  const allow = (config.EXTENSION_ORIGINS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (allow.includes(origin)) {
    return true;
  }
  if (origin.startsWith("chrome-extension://")) {
    if (config.NODE_ENV === "production") {
      return allow.includes(origin);
    }
    return allow.length === 0 || allow.includes(origin);
  }
  return false;
}

export async function registerApiGuard(
  app: FastifyInstance,
  config: AppConfig,
  pairingSecret: string,
): Promise<void> {
  await app.register(cors, {
    origin: (origin, cb) => {
      cb(null, originAllowed(origin, config));
    },
    allowedHeaders: ["Content-Type", "X-Pairing-Secret"],
    methods: ["GET", "POST", "PATCH", "OPTIONS"],
  });

  const hits = new Map<string, { count: number; windowStart: number }>();

  app.addHook("onRequest", async (request, _reply) => {
    if (isOpenPath(request.url)) {
      return;
    }
    if (config.NODE_ENV === "test") {
      return;
    }

    const origin = request.headers.origin;
    if (typeof origin === "string" && !originAllowed(origin, config)) {
      throw new AppError("FORBIDDEN_ORIGIN", "This origin is not allowed to call the local API.", 403);
    }

    if (request.method !== "GET" && request.method !== "HEAD" && request.method !== "OPTIONS") {
      const contentType = request.headers["content-type"];
      if (contentType && !contentType.toLowerCase().includes("application/json")) {
        throw new AppError(
          "UNSUPPORTED_MEDIA_TYPE",
          "State-changing requests must use application/json.",
          415,
        );
      }
    }

    const provided = headerValue(request, PAIRING_HEADER);
    if (!provided || provided !== pairingSecret) {
      throw new AppError(
        "PAIRING_REQUIRED",
        "A valid pairing secret is required. See pairing.txt in the data directory.",
        401,
      );
    }

    const key = `${request.ip}:${request.url.split("?")[0]}`;
    const now = Date.now();
    const current = hits.get(key);
    if (!current || now - current.windowStart > 60_000) {
      hits.set(key, { count: 1, windowStart: now });
      return;
    }
    current.count += 1;
    if (current.count > 120) {
      throw new AppError("RATE_LIMITED", "Too many requests. Try again in a minute.", 429);
    }
  });
}

function headerValue(request: FastifyRequest, name: string): string | undefined {
  const raw = request.headers[name];
  if (Array.isArray(raw)) {
    return raw[0];
  }
  return raw;
}