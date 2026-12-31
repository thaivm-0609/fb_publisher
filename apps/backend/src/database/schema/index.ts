import { sql } from "drizzle-orm";
import {
  sqliteTable,
  text,
  integer,
  index,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

const DEFAULT_TIMEZONE = "Asia/Ho_Chi_Minh";

export const sheets = sqliteTable(
  "sheets",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    spreadsheetId: text("spreadsheet_id").notNull().unique(),
    sheetName: text("sheet_name").notNull(),
    timezone: text("timezone").notNull().default(DEFAULT_TIMEZONE),
    isActive: integer("is_active", { mode: "boolean" }).notNull(),
    lastSyncedAt: text("last_synced_at"),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`),
    updatedAt: text("updated_at")
      .notNull()
      .default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`),
  },
);

export const pages = sqliteTable("pages", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  facebookPageId: text("facebook_page_id").notNull().unique(),
  pageName: text("page_name").notNull(),
  tokenRef: text("token_ref").notNull(),
  tokenExpiresAt: text("token_expires_at"),
  isActive: integer("is_active", { mode: "boolean" }).notNull(),
  createdAt: text("created_at")
    .notNull()
    .default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`),
  updatedAt: text("updated_at")
    .notNull()
    .default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`),
});

export const posts = sqliteTable(
  "posts",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    sheetId: integer("sheet_id")
      .notNull()
      .references(() => sheets.id),
    pageId: integer("page_id").references(() => pages.id),
    postKey: text("post_key").notNull(),
    title: text("title"),
    content: text("content").notNull(),
    imageUrl: text("image_url"),
    targetPageName: text("target_page_name"),
    scheduledAt: text("scheduled_at").notNull(),
    publishMode: text("publish_mode").notNull(),
    status: text("status").notNull(),
    facebookPostId: text("facebook_post_id"),
    facebookScheduledId: text("facebook_scheduled_id"),
    publishedAt: text("published_at"),
    lastError: text("last_error"),
    contentHash: text("content_hash").notNull(),
    lockToken: text("lock_token"),
    lockedAt: text("locked_at"),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`),
    updatedAt: text("updated_at")
      .notNull()
      .default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`),
  },
  (table) => [
    uniqueIndex("posts_sheet_id_post_key_unique").on(table.sheetId, table.postKey),
    index("posts_status_scheduled_at_idx").on(table.status, table.scheduledAt),
    index("posts_sheet_id_post_key_idx").on(table.sheetId, table.postKey),
  ],
);

export const publishAttempts = sqliteTable(
  "publish_attempts",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    postId: integer("post_id")
      .notNull()
      .references(() => posts.id),
    attemptNumber: integer("attempt_number").notNull(),
    publishMode: text("publish_mode").notNull(),
    status: text("status").notNull(),
    requestAt: text("request_at").notNull(),
    responseAt: text("response_at"),
    facebookObjectId: text("facebook_object_id"),
    httpStatus: integer("http_status"),
    errorCode: text("error_code"),
    errorMessage: text("error_message"),
    requestMetadata: text("request_metadata"),
    createdAt: text("created_at")
      .notNull()
      .default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`),
  },
  (table) => [
    uniqueIndex("publish_attempts_post_id_attempt_number_unique").on(
      table.postId,
      table.attemptNumber,
    ),
  ],
);

export const syncRuns = sqliteTable("sync_runs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  sheetId: integer("sheet_id")
    .notNull()
    .references(() => sheets.id),
  status: text("status").notNull(),
  totalRows: integer("total_rows"),
  processedRows: integer("processed_rows"),
  startedAt: text("started_at").notNull(),
  finishedAt: text("finished_at"),
  errorMessage: text("error_message"),
  createdAt: text("created_at")
    .notNull()
    .default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`),
});

export const appSettings = sqliteTable("app_settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: text("updated_at")
    .notNull()
    .default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`),
});

export const oauthTokens = sqliteTable("oauth_tokens", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  provider: text("provider").notNull(),
  accountId: text("account_id"),
  tokenRef: text("token_ref").notNull(),
  expiresAt: text("expires_at"),
  scopes: text("scopes"),
  createdAt: text("created_at")
    .notNull()
    .default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`),
  updatedAt: text("updated_at")
    .notNull()
    .default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`),
});