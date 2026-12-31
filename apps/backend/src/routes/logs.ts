import { desc } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { DEFAULT_TIMEZONE, logEntrySchema } from "@facebook-publisher/shared";
import type { AppDatabase } from "../database/client.js";
import { posts, publishAttempts, syncRuns } from "../database/schema/index.js";
import { syncErrorDetails, syncInvalidRows } from "../services/spreadsheet/sync-errors.js";
import { AppError } from "../utils/api-error.js";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function localDateKey(iso: string, timeZone: string): string | null {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function parseLogDate(raw: unknown): string | undefined {
  if (raw == null || raw === "") {
    return undefined;
  }
  if (typeof raw !== "string" || !DATE_RE.test(raw)) {
    throw new AppError("VALIDATION_ERROR", "date must be YYYY-MM-DD.", 400);
  }
  const year = Number(raw.slice(0, 4));
  const month = Number(raw.slice(5, 7));
  const day = Number(raw.slice(8, 10));
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    throw new AppError("VALIDATION_ERROR", "date must be YYYY-MM-DD.", 400);
  }
  return raw;
}

export async function registerLogRoutes(
  app: FastifyInstance,
  deps: { db: AppDatabase },
): Promise<void> {
  app.get("/api/logs", async (request, reply) => {
    const date = parseLogDate((request.query as { date?: string }).date);
    const syncQuery = deps.db.select().from(syncRuns).orderBy(desc(syncRuns.id));
    const attemptQuery = deps.db.select().from(publishAttempts).orderBy(desc(publishAttempts.id));
    const syncs = date ? await syncQuery : await syncQuery.limit(30);
    const attempts = date ? await attemptQuery : await attemptQuery.limit(30);
    const postRows = await deps.db.select().from(posts);
    const postById = new Map(postRows.map((p) => [p.id, p]));

    const entries = [
      ...syncs.map((s) => {
        const invalidRows = syncInvalidRows(s);
        const details = syncErrorDetails(s.errorMessage);
        const processed = s.processedRows ?? 0;
        const total = s.totalRows ?? 0;
        const message =
          s.status === "success"
            ? `Đồng bộ thành công (${processed}/${total} hàng)`
            : `Đồng bộ ${s.status}: xử lý ${processed}/${total} hàng, ${invalidRows} lỗi`;
        return {
          id: `sync-${s.id}`,
          at: s.finishedAt ?? s.startedAt,
          kind: "sync" as const,
          status: s.status,
          message,
          details,
        };
      }),
      ...attempts.map((a) => {
        const post = postById.get(a.postId);
        const key = post?.postKey ?? `#${a.postId}`;
        return {
          id: `publish-${a.id}`,
          at: a.responseAt ?? a.requestAt,
          kind: "publish" as const,
          status: a.status,
          message: a.errorMessage ? `Đăng ${key} lỗi` : `Đăng ${key} ${a.status}`,
          details: a.errorMessage ? [a.errorMessage] : [],
        };
      }),
    ]
      .filter((entry) => !date || localDateKey(entry.at, DEFAULT_TIMEZONE) === date)
      .sort((a, b) => b.at.localeCompare(a.at))
      .slice(0, date ? undefined : 50)
      .map((e) => logEntrySchema.parse(e));

    return reply.send(entries);
  });
}
