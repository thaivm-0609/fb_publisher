import type { FastifyInstance } from "fastify";
import { larkAuthStartResponseSchema, larkAuthStatusSchema } from "@facebook-publisher/shared";
import type { LarkOAuthService } from "../services/lark/oauth.js";
import { AppError } from "../utils/api-error.js";

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => {
    const map: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };
    return map[char] ?? char;
  });
}

function callbackHtml(ok: boolean, message: string): string {
  const title = ok ? "Lark connected" : "Lark connection failed";
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>${title}</title>
  </head>
  <body>
    <h1>${title}</h1>
    <p>${escapeHtml(message)}</p>
    <p>You can close this tab and return to Facebook Publisher.</p>
  </body>
</html>`;
}

export async function registerLarkAuthRoutes(
  app: FastifyInstance,
  deps: { larkOAuth: LarkOAuthService },
): Promise<void> {
  app.post("/api/auth/lark/start", async (_request, reply) => {
    const result = await deps.larkOAuth.startAuthorization();
    return reply.send(larkAuthStartResponseSchema.parse(result));
  });

  app.get("/api/auth/lark/callback", async (request, reply) => {
    const query = request.query as {
      code?: string;
      state?: string;
      error?: string;
    };
    try {
      await deps.larkOAuth.handleCallback(query);
      return reply
        .type("text/html")
        .send(callbackHtml(true, "Your Lark account is connected. Tokens are stored securely on this computer."));
    } catch (err) {
      request.log.error({ err }, "Lark OAuth callback failed");
      const message =
        err instanceof AppError
          ? err.message
          : err instanceof Error
            ? err.message
            : "Authorization failed.";
      const status = err instanceof AppError ? err.httpStatus : 500;
      return reply.status(status).type("text/html").send(callbackHtml(false, message));
    }
  });

  app.get("/api/auth/lark/status", async (_request, reply) => {
    const status = await deps.larkOAuth.getStatus();
    return reply.send(larkAuthStatusSchema.parse(status));
  });

  app.post("/api/auth/lark/disconnect", async (_request, reply) => {
    await deps.larkOAuth.disconnect();
    return reply.send({ disconnected: true });
  });
}
