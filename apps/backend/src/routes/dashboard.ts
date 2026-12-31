import { desc, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { dashboardResponseSchema, postRecordSchema } from "@facebook-publisher/shared";
import type { AppDatabase } from "../database/client.js";
import { posts, publishAttempts, sheets, syncRuns } from "../database/schema/index.js";
import type { LarkOAuthService } from "../services/lark/oauth.js";
import type { MetaAuthService } from "../services/meta/oauth.js";
import { syncInvalidRows } from "../services/spreadsheet/sync-errors.js";

export async function registerDashboardRoutes(
  app: FastifyInstance,
  deps: {
    db: AppDatabase;
    larkOAuth: LarkOAuthService;
    metaAuth: MetaAuthService;
  },
): Promise<void> {
  app.get("/api/dashboard", async (_request, reply) => {
    const lark = await deps.larkOAuth.getStatus();
    const meta = await deps.metaAuth.getStatus();
    const page = await deps.metaAuth.getSelectedPage();
    const allPosts = await deps.db.select().from(posts);
    const latestSync = (
      await deps.db.select().from(syncRuns).orderBy(desc(syncRuns.id)).limit(1)
    )[0];
    const invalidRows = latestSync ? syncInvalidRows(latestSync) : 0;
    const counts = {
      pending: allPosts.filter((p) => p.status === "pending").length,
      scheduledOnFacebook: allPosts.filter((p) => p.status === "scheduled_on_facebook").length,
      published: allPosts.filter((p) => p.status === "published").length,
      failed: allPosts.filter((p) => p.status === "failed").length,
      unknown: allPosts.filter((p) => p.status === "unknown").length,
      needsReview: allPosts.filter((p) => p.status === "needs_review").length,
      syncInvalid: invalidRows,
    };
    const upcoming = allPosts
      .filter((p) => p.status === "pending")
      .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt))
      .slice(0, 5);

    const sheetRows = await deps.db.select().from(sheets).where(eq(sheets.isActive, true));
    const lastSyncedAt = sheetRows[0]?.lastSyncedAt ?? latestSync?.finishedAt ?? null;
    const lastPublish = await deps.db
      .select()
      .from(publishAttempts)
      .orderBy(desc(publishAttempts.id))
      .limit(1);
    const lastPublishedAt = lastPublish[0]?.responseAt ?? lastPublish[0]?.requestAt ?? null;

    return reply.send(
      dashboardResponseSchema.parse({
        larkConnected: lark.connected,
        metaConnected: meta.connected,
        pageName: page?.pageName ?? null,
        lastSyncedAt,
        lastPublishedAt,
        counts,
        lastSync: latestSync
          ? {
              status: latestSync.status,
              totalRows: latestSync.totalRows,
              processedRows: latestSync.processedRows,
              invalidRows,
              errorMessage: latestSync.errorMessage,
              finishedAt: latestSync.finishedAt,
            }
          : null,
        upcoming: upcoming.map((p) => postRecordSchema.parse(p)),
      }),
    );
  });
}
