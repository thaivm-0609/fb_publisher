import type { FastifyInstance } from "fastify";
import { metaAuthStartResponseSchema, metaAuthStatusSchema } from "@facebook-publisher/shared";
import type { MetaAuthService } from "../services/meta/oauth.js";
import { AppError } from "../utils/api-error.js";

function callbackHtml(ok: boolean, message: string): string {
  const title = ok ? "Facebook connected" : "Facebook connection failed";
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>${title}</title>
  </head>
  <body>
    <h1>${title}</h1>
    <p>${message}</p>
    <p>You can close this tab and return to Facebook Publisher.</p>
  </body>
</html>`;
}

export async function registerMetaAuthRoutes(
  app: FastifyInstance,
  deps: { metaAuth: MetaAuthService },
): Promise<void> {
  app.post("/api/auth/meta/start", async (_request, reply) => {
    const result = await deps.metaAuth.startAuthorization();
    return reply.send(metaAuthStartResponseSchema.parse(result));
  });

  app.get("/api/auth/meta/callback", async (request, reply) => {
    const query = request.query as {
      code?: string;
      state?: string;
      error?: string;
    };
    try {
      await deps.metaAuth.handleCallback(query);
      return reply
        .type("text/html")
        .send(
          callbackHtml(
            true,
            "Your Facebook account is connected. Next, select a Page you manage.",
          ),
        );
    } catch (err) {
      const message = err instanceof AppError ? err.message : "Authorization failed.";
      const status = err instanceof AppError ? err.httpStatus : 500;
      return reply.status(status).type("text/html").send(callbackHtml(false, message));
    }
  });

  app.get("/api/auth/meta/status", async (_request, reply) => {
    const status = await deps.metaAuth.getStatus();
    return reply.send(metaAuthStatusSchema.parse(status));
  });

  app.post("/api/auth/meta/disconnect", async (_request, reply) => {
    await deps.metaAuth.disconnect();
    return reply.send({ disconnected: true });
  });
}