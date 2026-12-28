import type { FastifyInstance } from "fastify";
import { statusResponseSchema } from "@facebook-publisher/shared";
import type { LarkOAuthService } from "../services/lark/oauth.js";
import type { MetaAuthService } from "../services/meta/oauth.js";
import type { WorkerRuntime } from "../workers/runtime.js";

export async function registerStatusRoutes(
  app: FastifyInstance,
  deps: {
    larkOAuth: LarkOAuthService;
    metaAuth: MetaAuthService;
    workers: WorkerRuntime;
    maxLocalLatenessMinutes: number;
  },
): Promise<void> {
  app.get("/api/status", async (_request, reply) => {
    const lark = await deps.larkOAuth.getStatus();
    const meta = await deps.metaAuth.getStatus();
    const page = await deps.metaAuth.getSelectedPage();
    const workers = deps.workers.status();
    return reply.send(
      statusResponseSchema.parse({
        larkConnected: lark.connected,
        metaConnected: meta.connected,
        pageSelected: Boolean(page),
        scheduler: workers.scheduler,
        sheetSync: workers.sheetSync,
        maxLocalLatenessMinutes: deps.maxLocalLatenessMinutes,
      }),
    );
  });
}