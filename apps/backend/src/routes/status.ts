import type { FastifyInstance } from "fastify";
import { statusResponseSchema } from "@facebook-publisher/shared";
import type { GoogleOAuthService } from "../services/google-sheets/oauth.js";
import type { MetaAuthService } from "../services/meta/oauth.js";
import type { WorkerRuntime } from "../workers/runtime.js";

export async function registerStatusRoutes(
  app: FastifyInstance,
  deps: {
    googleOAuth: GoogleOAuthService;
    metaAuth: MetaAuthService;
    workers: WorkerRuntime;
    maxLocalLatenessMinutes: number;
  },
): Promise<void> {
  app.get("/api/status", async (_request, reply) => {
    const google = await deps.googleOAuth.getStatus();
    const meta = await deps.metaAuth.getStatus();
    const page = await deps.metaAuth.getSelectedPage();
    const workers = deps.workers.status();
    return reply.send(
      statusResponseSchema.parse({
        googleConnected: google.connected,
        metaConnected: meta.connected,
        pageSelected: Boolean(page),
        scheduler: workers.scheduler,
        sheetSync: workers.sheetSync,
        maxLocalLatenessMinutes: deps.maxLocalLatenessMinutes,
      }),
    );
  });
}