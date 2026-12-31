export const DEFAULT_API_HOST = "127.0.0.1" as const;
export const DEFAULT_API_PORT = 3789 as const;
export const DEFAULT_TIMEZONE = "Asia/Ho_Chi_Minh" as const;
export const DEFAULT_SHEET_TAB_NAME = "Content Calendar" as const;
export const DEFAULT_BASE_TABLE_NAME = "FB Page" as const;
export const DEFAULT_BASE_VIEW_NAME = "Content Master" as const;

/** Lark OAuth scopes: refresh token + Sheets + Wiki/Base + media download. */
export const LARK_OAUTH_SCOPES =
  "offline_access sheets:spreadsheet bitable:app wiki:wiki:readonly drive:drive" as const;

export const DEFAULT_LARK_OPEN_API_BASE = "https://open.larksuite.com" as const;
export const DEFAULT_LARK_ACCOUNTS_BASE = "https://accounts.larksuite.com" as const;

/** Current Graph API version verified against Meta docs (Pages API / Login) during Milestone 3. */
export const DEFAULT_META_GRAPH_API_VERSION = "v27.0" as const;

/** Permissions required to list Pages and publish as the Page (official Page Feed docs). */
export const META_OAUTH_SCOPES = [
  "pages_show_list",
  "pages_read_engagement",
  "pages_manage_posts",
] as const;

export const PUBLISH_SAFE_RETRY_STATUSES = ["pending", "failed"] as const;

export const SHEET_HEADERS = [
  "post_key",
  "title",
  "content",
  "image_url",
  "scheduled_at",
  "publish_mode",
  "status",
  "facebook_post_id",
  "published_at",
  "error_message",
] as const;

export type SheetHeader = (typeof SHEET_HEADERS)[number];

export const PUBLISH_MODES = ["local", "facebook"] as const;
export type PublishMode = (typeof PUBLISH_MODES)[number];

export const POST_STATUSES = [
  "pending",
  "submitting",
  "scheduled_on_facebook",
  "published",
  "failed",
  "unknown",
  "cancelled",
  "needs_review",
] as const;
export type PostStatus = (typeof POST_STATUSES)[number];

/** Statuses where Sheet content/schedule changes must not silently republish. */
export const POST_STATUSES_LOCKED_FOR_CONTENT_CHANGE = [
  "submitting",
  "scheduled_on_facebook",
  "published",
  "unknown",
] as const;

export const ATTEMPT_STATUSES = ["started", "success", "failed", "unknown"] as const;
export type AttemptStatus = (typeof ATTEMPT_STATUSES)[number];

export const SYNC_RUN_STATUSES = ["running", "success", "partial", "failed"] as const;
export type SyncRunStatus = (typeof SYNC_RUN_STATUSES)[number];
