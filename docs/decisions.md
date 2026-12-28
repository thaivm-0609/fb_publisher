# Architecture decisions

## ADR-001: Monorepo with pnpm workspaces

**Context:** Extension and backend share types and Zod schemas.

**Decision:** Use pnpm workspaces with `packages/shared`, `apps/backend`, and `apps/extension`.

## ADR-002: SQLite driver for Drizzle

**Context:** Native SQLite on Windows; packaging may be tricky later.

**Decision:** Use `better-sqlite3` with Drizzle for Milestone 1. Re-evaluate packaging (pkg/nexe vs installer) in Milestone 7 per architecture doc.

## ADR-003: Application data directory

**Decision:** Database and logs under `%LOCALAPPDATA%\FacebookPublisher\`. Override with `DATA_DIR` for tests.

## ADR-004: API prefix and health

**Decision:** All REST routes under `/api`; health at `GET /api/health` with JSON `{ status: "ok", version, database: "ok" }`.

## ADR-005: Configuration

**Decision:** Validate environment with Zod at startup; defaults: host `127.0.0.1`, port `3789`, timezone `Asia/Ho_Chi_Minh`, log level `info`.

## ADR-007: Lark OAuth and token storage

**Decision:** Replaced Google Sheets with Lark Sheets as the planner. Authorization Code + `state`; loopback `http://127.0.0.1:<port>/api/auth/lark/callback`; App ID/Secret in `.env`. Token JSON is stored via `keytar`. SQLite `oauth_tokens` uses provider `lark`. Tests inject a token exchanger and an in-memory spreadsheet client. Feishu uses `LARK_OPEN_API_BASE` / `LARK_ACCOUNTS_BASE`.

## ADR-008: Sheet sync write-back

**Decision:** SQLite is operational source of truth. After upsert, re-read column A and update only G–J (`status`, `facebook_post_id`, `published_at`, `error_message`) by `post_key`. Duplicate `post_key` values in one sync are rejected. Content changes on locked statuses (`submitting`, `scheduled_on_facebook`, `published`, `unknown`) set `needs_review` without applying the new content.

## ADR-009: Meta Graph API version and publishing edges

**Decision:** Configurable `META_GRAPH_API_VERSION`, default `v27.0` as documented by Meta Pages API / Facebook Login at Milestone 3 implementation. Text posts use `POST /{page-id}/feed` with `message`. Single-image posts use `POST /{page-id}/photos` with public `url` and `caption` (not the deprecated `message`/`name` photo fields). Page tokens come from `GET /me/accounts`. OAuth uses `response_type=code` and server-side code exchange (app secret never in the extension). Timeouts after `fetch` has been invoked become `unknown` and are not auto-retried.

## ADR-010: Local scheduler claiming and lateness

**Decision:** Due jobs live in SQLite. Each tick `SELECT` then `UPDATE ... WHERE status='pending'` (WAL). Overdue local posts older than `MAX_LOCAL_LATENESS_MINUTES` (default 24h) become `needs_review` instead of surprise-publishing. Stale `submitting` with a `started` attempt becomes `unknown`; with no attempt, reset to `pending`. Images are downloaded (HTTPS, no private IPs, type/size limits) then uploaded to `/{page-id}/photos` as `source`. Sheet G–J is updated after each local publish result; SQLite remains source of truth if the Sheet write fails.

## ADR-011: Extension pairing and CORS

**Decision:** Health and OAuth callbacks stay unauthenticated. All other `/api` routes require `X-Pairing-Secret`. The secret is generated into `%LOCALAPPDATA%\FacebookPublisher\pairing.txt` (or `LOCAL_PAIRING_SECRET`). Development allows any `chrome-extension://` origin; production must set `EXTENSION_ORIGINS`. The extension stores only backend URL + pairing secret, never Lark/Meta tokens.

## ADR-006: Drizzle schema layout

**Decision:** Single `schema/index.ts` module (architecture folder preserved) to satisfy both TypeScript `NodeNext` resolution and drizzle-kit loading. Migrations are resolved at runtime from `src/database/migrations` even when running compiled `dist/` output (Milestone 7 may copy migrations into the install bundle).