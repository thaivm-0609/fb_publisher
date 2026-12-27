import { desc } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { logEntrySchema } from "@facebook-publisher/shared";
import type { AppDatabase } from "../database/client.js";
import { posts, publishAttempts, syncRuns } from "../database/schema/index.js";

export async function registerLogRoutes(
  app: FastifyInstance,
  deps: { db: AppDatabase },
): Promise<void> {
  app.get("/api/logs", async (_request, reply) => {
    const syncs = await deps.db.select().from(syncRuns).orderBy(desc(syncRuns.id)).limit(30);
    const attempts = await deps.db
      .select()
      .from(publishAttempts)
      .orderBy(desc(publishAttempts.id))
      .limit(30);
    const postRows = await deps.db.select().from(posts);
    const postById = new Map(postRows.map((p) => [p.id, p]));

    const entries = [
      ...syncs.map((s) => ({
        at: s.finishedAt ?? s.startedAt,
        kind: "sync" as const,
        status: s.status,
        message: s.errorMessage
          ? `Sheet sync ${s.status}: ${s.errorMessage}`
          : `Sheet sync ${s.status} (${s.processedRows ?? 0}/${s.totalRows ?? 0} rows)`,
      })),
      ...attempts.map((a) => {
        const post = postById.get(a.postId);
        const key = post?.postKey ?? `#${a.postId}`;
        return {
          at: a.responseAt ?? a.requestAt,
          kind: "publish" as const,
          status: a.status,
          message: a.errorMessage
            ? `Publish ${key}: ${a.errorMessage}`
            : `Publish ${key} ${a.status}`,
        };
      }),
    ]
      .sort((a, b) => b.at.localeCompare(a.at))
      .slice(0, 50)
      .map((e) => logEntrySchema.parse(e));

    return reply.send(entries);
  });
}