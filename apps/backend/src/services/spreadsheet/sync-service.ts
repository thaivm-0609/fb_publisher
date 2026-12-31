import { and, desc, eq } from "drizzle-orm";
import {
  DEFAULT_BASE_TABLE_NAME,
  DEFAULT_BASE_VIEW_NAME,
  DEFAULT_SHEET_TAB_NAME,
  DEFAULT_TIMEZONE,
  POST_STATUSES_LOCKED_FOR_CONTENT_CHANGE,
  type SyncRunResult,
} from "@facebook-publisher/shared";
import type { AppDatabase } from "../../database/client.js";
import { posts, sheets, syncRuns } from "../../database/schema/index.js";
import { AppError } from "../../utils/api-error.js";
import { utcNow } from "../../utils/time.js";
import { parsePlannerUrl } from "../lark/url.js";
import type { SpreadsheetApi } from "./api.js";
import type { LarkAccountIdentity } from "../lark/bitable-map.js";
import { calculateContentHash } from "./content-hash.js";
import { assertValidTimezone } from "./date-parse.js";
import { parseDataRow, validateHeaders, type RowParseError } from "./row-parser.js";

type SheetRow = typeof sheets.$inferSelect;

const LOCKED = new Set<string>(POST_STATUSES_LOCKED_FOR_CONTENT_CHANGE);

function facebookPostLink(facebookPostId: string): string {
  return `https://www.facebook.com/${facebookPostId}`;
}

function formatRowErrors(rowErrors: RowParseError[]): string {
  const details = rowErrors.map((err) => {
    const field = err.field ? ` (${err.field})` : "";
    return `Row ${err.row}${field}: ${err.message}`;
  });
  return `${rowErrors.length} row(s) failed validation.\n${details.join("\n")}`;
}

export class SyncService {
  constructor(
    private readonly db: AppDatabase,
    private readonly sheetsApi: SpreadsheetApi,
    private readonly defaultTimezone: string = DEFAULT_TIMEZONE,
    private readonly plannerContext?: {
      getLarkAccount?: () => Promise<LarkAccountIdentity | null>;
      listAccessiblePageNames?: () => Promise<string[]>;
    },
  ) {}

  private async readOptions(timezone: string) {
    const larkAccount = this.plannerContext?.getLarkAccount
      ? await this.plannerContext.getLarkAccount()
      : undefined;
    let accessiblePageNames: string[] | undefined;
    if (this.plannerContext?.listAccessiblePageNames) {
      try {
        accessiblePageNames = await this.plannerContext.listAccessiblePageNames();
      } catch (err) {
        if (err instanceof AppError && err.code === "META_NOT_CONNECTED") {
          accessiblePageNames = undefined;
        } else {
          throw err;
        }
      }
    }
    return { timezone, larkAccount, accessiblePageNames };
  }

  async listSheets() {
    const rows = await this.db.select().from(sheets);
    return rows.map((s) => ({
      id: s.id,
      spreadsheetId: s.spreadsheetId,
      sheetName: s.sheetName,
      timezone: s.timezone,
      isActive: s.isActive,
      lastSyncedAt: s.lastSyncedAt,
    }));
  }

  async connect(input: {
    spreadsheetUrl: string;
    sheetName?: string;
    viewName?: string;
    timezone?: string;
  }): Promise<{
    id: number;
    spreadsheetId: string;
    sheetName: string;
    timezone: string;
    isActive: boolean;
    lastSyncedAt: string | null;
  }> {
    const parsed = parsePlannerUrl(input.spreadsheetUrl);
    const isBase = parsed.kind !== "sheet";
    const sheetName =
      input.sheetName?.trim() ||
      (isBase ? DEFAULT_BASE_TABLE_NAME : DEFAULT_SHEET_TAB_NAME);
    const viewName =
      input.viewName?.trim() || (isBase ? DEFAULT_BASE_VIEW_NAME : undefined);
    const timezone = input.timezone?.trim() || this.defaultTimezone;
    assertValidTimezone(timezone);

    const resolved = await this.sheetsApi.resolveConnection({
      spreadsheetUrl: input.spreadsheetUrl,
      sheetName,
      viewName,
    });
    const spreadsheetId = resolved.spreadsheetId;
    const resolvedSheetName = resolved.sheetName;

    const now = utcNow();
    const existing = await this.db
      .select()
      .from(sheets)
      .where(eq(sheets.spreadsheetId, spreadsheetId));
    const current = existing[0];

    await this.db.update(sheets).set({ isActive: false, updatedAt: now });

    if (current) {
      await this.db
        .update(sheets)
        .set({
          sheetName: resolvedSheetName,
          timezone,
          isActive: true,
          updatedAt: now,
        })
        .where(eq(sheets.id, current.id));
      return {
        id: current.id,
        spreadsheetId,
        sheetName: resolvedSheetName,
        timezone,
        isActive: true,
        lastSyncedAt: current.lastSyncedAt,
      };
    }

    const inserted = await this.db
      .insert(sheets)
      .values({
        spreadsheetId,
        sheetName: resolvedSheetName,
        timezone,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      })
      .returning({ id: sheets.id });

    const id = inserted[0]?.id;
    if (id === undefined) {
      throw new AppError("INTERNAL_ERROR", "Failed to store spreadsheet connection.", 500);
    }
    return {
      id,
      spreadsheetId,
      sheetName: resolvedSheetName,
      timezone,
      isActive: true,
      lastSyncedAt: null,
    };
  }

  async sync(sheetId?: number): Promise<SyncRunResult> {
    const sheet = await this.resolveSheet(sheetId);
    const startedAt = utcNow();
    const insertedRun = await this.db
      .insert(syncRuns)
      .values({
        sheetId: sheet.id,
        status: "running",
        startedAt,
        createdAt: startedAt,
      })
      .returning({ id: syncRuns.id });
    const runId = insertedRun[0]?.id;
    if (runId === undefined) {
      throw new AppError("INTERNAL_ERROR", "Failed to create a sync run.", 500);
    }

    const rowErrors: RowParseError[] = [];
    let processedRows = 0;
    let skippedRows = 0;

    try {
      const grid = await this.sheetsApi.readGrid(
        sheet.spreadsheetId,
        sheet.sheetName,
        await this.readOptions(sheet.timezone),
      );
      validateHeaders(grid[0]);

      const dataRows = grid.slice(1);
      const parsed: Array<Exclude<ReturnType<typeof parseDataRow>, "empty">> = [];

      for (let i = 0; i < dataRows.length; i++) {
        const rowNumber = i + 2;
        const raw = dataRows[i] ?? [];
        try {
          const result = parseDataRow(raw, rowNumber, sheet.timezone);
          if (result === "empty") {
            skippedRows += 1;
            continue;
          }
          parsed.push(result);
        } catch (err) {
          skippedRows += 1;
          if (err instanceof AppError) {
            rowErrors.push({
              row: rowNumber,
              field: typeof err.details?.field === "string" ? err.details.field : undefined,
              message: err.message,
            });
          } else {
            rowErrors.push({ row: rowNumber, message: "Unexpected row error." });
          }
        }
      }

      const keyCounts = new Map<string, number>();
      for (const row of parsed) {
        keyCounts.set(row.postKey, (keyCounts.get(row.postKey) ?? 0) + 1);
      }
      const duplicateKeys = new Set(
        [...keyCounts.entries()].filter(([, n]) => n > 1).map(([k]) => k),
      );
      const uniqueRows = parsed.filter((row) => {
        if (duplicateKeys.has(row.postKey)) {
          rowErrors.push({
            row: row.rowNumber,
            field: "post_key",
            message: `Duplicate post_key '${row.postKey}' was rejected.`,
          });
          skippedRows += 1;
          return false;
        }
        return true;
      });

      for (const row of uniqueRows) {
        await this.upsertPost(sheet, row);
        processedRows += 1;
      }

      await this.writeManagedColumns(sheet);

      const finishedAt = utcNow();
      const status =
        rowErrors.length === 0 ? "success" : processedRows === 0 ? "failed" : "partial";
      const errorMessage = rowErrors.length === 0 ? null : formatRowErrors(rowErrors);

      await this.db
        .update(syncRuns)
        .set({
          status,
          totalRows: dataRows.length,
          processedRows,
          finishedAt,
          errorMessage,
        })
        .where(eq(syncRuns.id, runId));

      await this.db
        .update(sheets)
        .set({ lastSyncedAt: finishedAt, updatedAt: finishedAt })
        .where(eq(sheets.id, sheet.id));

      return {
        id: runId,
        sheetId: sheet.id,
        status,
        totalRows: dataRows.length,
        processedRows,
        skippedRows,
        invalidRows: rowErrors.length,
        startedAt,
        finishedAt,
        errorMessage,
        rowErrors,
      };
    } catch (err) {
      const finishedAt = utcNow();
      const message = err instanceof Error ? err.message : "Sync failed.";
      await this.db
        .update(syncRuns)
        .set({
          status: "failed",
          processedRows,
          finishedAt,
          errorMessage: message,
        })
        .where(eq(syncRuns.id, runId));
      throw err;
    }
  }

  async latestSyncRun(sheetId: number) {
    const rows = await this.db
      .select()
      .from(syncRuns)
      .where(eq(syncRuns.sheetId, sheetId))
      .orderBy(desc(syncRuns.id))
      .limit(1);
    return rows[0] ?? null;
  }

  private async resolveSheet(sheetId?: number): Promise<SheetRow> {
    if (sheetId !== undefined) {
      const rows = await this.db.select().from(sheets).where(eq(sheets.id, sheetId));
      const sheet = rows[0];
      if (!sheet) {
        throw new AppError("SHEET_NOT_FOUND", "The spreadsheet connection was not found.", 404);
      }
      return sheet;
    }
    const rows = await this.db.select().from(sheets).where(eq(sheets.isActive, true));
    const sheet = rows[0];
    if (!sheet) {
      throw new AppError(
        "SHEET_NOT_CONFIGURED",
        "Connect a spreadsheet before synchronizing.",
        400,
      );
    }
    return sheet;
  }

  private async upsertPost(
    sheet: SheetRow,
    row: {
      postKey: string;
      title: string | null;
      content: string;
      imageUrl: string | null;
      scheduledAt: string;
      publishMode: string;
      targetPageName: string | null;
    },
  ): Promise<void> {
    const now = utcNow();
    const contentHash = calculateContentHash({
      title: row.title,
      content: row.content,
      imageUrl: row.imageUrl,
      scheduledAt: row.scheduledAt,
      publishMode: row.publishMode,
    });

    const existingRows = await this.db
      .select()
      .from(posts)
      .where(and(eq(posts.sheetId, sheet.id), eq(posts.postKey, row.postKey)));
    const existing = existingRows[0];

    if (!existing) {
      await this.db.insert(posts).values({
        sheetId: sheet.id,
        postKey: row.postKey,
        title: row.title,
        content: row.content,
        imageUrl: row.imageUrl,
        targetPageName: row.targetPageName,
        scheduledAt: row.scheduledAt,
        publishMode: row.publishMode,
        status: "pending",
        contentHash,
        lastError: null,
        createdAt: now,
        updatedAt: now,
      });
      return;
    }

    if (existing.contentHash === contentHash) {
      await this.db
        .update(posts)
        .set({ updatedAt: now })
        .where(eq(posts.id, existing.id));
      return;
    }

    if (LOCKED.has(existing.status)) {
      await this.db
        .update(posts)
        .set({
          status: "needs_review",
          lastError:
            "Sheet content or schedule changed after an external publish/schedule request. Manual review required.",
          updatedAt: now,
        })
        .where(eq(posts.id, existing.id));
      return;
    }

    await this.db
      .update(posts)
      .set({
        title: row.title,
        content: row.content,
        imageUrl: row.imageUrl,
        targetPageName: row.targetPageName,
        scheduledAt: row.scheduledAt,
        publishMode: row.publishMode,
        contentHash,
        lastError: null,
        updatedAt: now,
      })
      .where(eq(posts.id, existing.id));
  }

  async writeManagedFieldsForPost(postId: number): Promise<void> {
    const postRows = await this.db.select().from(posts).where(eq(posts.id, postId));
    const post = postRows[0];
    if (!post) {
      return;
    }
    const sheetRows = await this.db.select().from(sheets).where(eq(sheets.id, post.sheetId));
    const sheet = sheetRows[0];
    if (!sheet) {
      return;
    }
    await this.writeManagedColumns(sheet, post.postKey);
  }

  private async writeManagedColumns(sheet: SheetRow, onlyPostKey?: string): Promise<void> {
    const allPosts = await this.db.select().from(posts).where(eq(posts.sheetId, sheet.id));
    const larkAccount = this.plannerContext?.getLarkAccount
      ? await this.plannerContext.getLarkAccount()
      : null;

    if (this.sheetsApi.updateManagedByPostKey) {
      for (const post of allPosts) {
        if (onlyPostKey && post.postKey !== onlyPostKey) {
          continue;
        }
        await this.sheetsApi.updateManagedByPostKey(sheet.spreadsheetId, post.postKey, {
          status: post.status,
          facebookPostId: post.facebookPostId,
          publishedAt: post.publishedAt,
          errorMessage: post.lastError,
          postLink: post.facebookPostId ? facebookPostLink(post.facebookPostId) : null,
          publisherOpenId: post.status === "published" ? larkAccount?.openId ?? null : null,
          publisherName: post.status === "published" ? larkAccount?.name ?? null : null,
        });
      }
      return;
    }

    const grid = await this.sheetsApi.readGrid(sheet.spreadsheetId, sheet.sheetName, {
      timezone: sheet.timezone,
    });
    const keyToRow = new Map<string, number>();
    for (let i = 1; i < grid.length; i++) {
      const key = (grid[i]?.[0] ?? "").trim();
      if (key) {
        keyToRow.set(key, i + 1);
      }
    }

    for (const post of allPosts) {
      if (onlyPostKey && post.postKey !== onlyPostKey) {
        continue;
      }
      const rowNumber = keyToRow.get(post.postKey);
      if (rowNumber === undefined) {
        continue;
      }
      await this.sheetsApi.updateManagedRow(sheet.spreadsheetId, sheet.sheetName, rowNumber, {
        status: post.status,
        facebookPostId: post.facebookPostId,
        publishedAt: post.publishedAt,
        errorMessage: post.lastError,
      });
    }
  }
}
