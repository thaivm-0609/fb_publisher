import type { FastifyInstance } from "fastify";
import { googleAuthStartResponseSchema, googleAuthStatusSchema } from "@facebook-publisher/shared";
import type { GoogleOAuthService } from "../services/google-sheets/oauth.js";
import { AppError } from "../utils/api-error.js";

function callbackHtml(ok: boolean, message: string): string {
  const title = ok ? "Google connected" : "Google connection failed";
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

export async function registerGoogleAuthRoutes(
  app: FastifyInstance,
  deps: { googleOAuth: GoogleOAuthService },
): Promise<void> {
  app.post("/api/auth/google/start", async (_request, reply) => {
    const result = await deps.googleOAuth.startAuthorization();
    return reply.send(googleAuthStartResponseSchema.parse(result));
  });

  app.get("/api/auth/google/callback", async (request, reply) => {
    const query = request.query as {
      code?: string;
      state?: string;
      error?: string;
    };
    try {
      await deps.googleOAuth.handleCallback(query);
      return reply
        .type("text/html")
        .send(callbackHtml(true, "Your Google account is connected. Tokens are stored securely on this computer."));
    } catch (err) {
      const message = err instanceof AppError ? err.message : "Authorization failed.";
      const status = err instanceof AppError ? err.httpStatus : 500;
      return reply.status(status).type("text/html").send(callbackHtml(false, message));
    }
  });

  app.get("/api/auth/google/status", async (_request, reply) => {
    const status = await deps.googleOAuth.getStatus();
    return reply.send(googleAuthStatusSchema.parse(status));
  });

  app.post("/api/auth/google/disconnect", async (_request, reply) => {
    await deps.googleOAuth.disconnect();
    return reply.send({ disconnected: true });
  });
}