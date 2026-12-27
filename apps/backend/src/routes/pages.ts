import type { FastifyInstance } from "fastify";
import {
  pageRecordSchema,
  pagesResponseSchema,
  selectPageRequestSchema,
} from "@facebook-publisher/shared";
import type { MetaAuthService } from "../services/meta/oauth.js";

export async function registerPageRoutes(
  app: FastifyInstance,
  deps: { metaAuth: MetaAuthService },
): Promise<void> {
  app.get("/api/pages", async (_request, reply) => {
    const selected = await deps.metaAuth.getSelectedPage();
    let accessible: Array<{ facebookPageId: string; pageName: string; tasks: string[] }> = [];
    const status = await deps.metaAuth.getStatus();
    if (status.connected) {
      accessible = await deps.metaAuth.listAccessiblePages();
    }
    return reply.send(
      pagesResponseSchema.parse({
        selected: selected
          ? {
              id: selected.id,
              facebookPageId: selected.facebookPageId,
              pageName: selected.pageName,
              isActive: selected.isActive,
              tokenExpiresAt: selected.tokenExpiresAt,
            }
          : null,
        accessible,
      }),
    );
  });

  app.post("/api/pages/select", async (request, reply) => {
    const body = selectPageRequestSchema.parse(request.body);
    const page = await deps.metaAuth.selectPage(body.facebookPageId);
    return reply.status(200).send(pageRecordSchema.parse(page));
  });
}