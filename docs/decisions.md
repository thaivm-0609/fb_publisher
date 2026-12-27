# Architecture decisions

## ADR-001: Monorepo with pnpm workspaces

**Context:** Extension and backend share types and Zod schemas.

**Decision:** Use pnpm workspaces with `packages/shared`, `apps/backend`, and (later) `apps/extension`.

## ADR-002: SQLite driver for Drizzle

**Context:** Native SQLite on Windows; packaging may be tricky later.

**Decision:** Use `better-sqlite3` with Drizzle for Milestone 1. Re-evaluate packaging (pkg/nexe vs installer) in Milestone 7 per architecture doc.

## ADR-003: Application data directory

**Decision:** Database and logs under `%LOCALAPPDATA%\FacebookPublisher\`. Override with `DATA_DIR` for tests.

## ADR-004: API prefix and health

**Decision:** All REST routes under `/api`; health at `GET /api/health` with JSON `{ status: "ok", version, database: "ok" }`.

## ADR-005: Configuration

**Decision:** Validate environment with Zod at startup; defaults: host `127.0.0.1`, port `3789`, timezone `Asia/Ho_Chi_Minh`, log level `info`.

## ADR-007: Google OAuth and token storage

**Decision:** Authorization Code + PKCE; loopback `http://127.0.0.1:<port>/api/auth/google/callback`; one-time `state` in `app_settings` (10 minutes). Token JSON is stored via `keytar` (Windows Credential Manager). SQLite `oauth_tokens` stores only `token_ref` and metadata. Tests inject a token exchanger and an in-memory Sheets client.

## ADR-008: Sheet sync write-back

**Decision:** SQLite is operational source of truth. After upsert, re-read column A and update only G–J (`status`, `facebook_post_id`, `published_at`, `error_message`) by `post_key`. Duplicate `post_key` values in one sync are rejected. Content changes on locked statuses (`submitting`, `scheduled_on_facebook`, `published`, `unknown`) set `needs_review` without applying the new content.

## ADR-006: Drizzle schema layout

**Decision:** Single `schema/index.ts` module (architecture folder preserved) to satisfy both TypeScript `NodeNext` resolution and drizzle-kit loading. Migrations are resolved at runtime from `src/database/migrations` even when running compiled `dist/` output (Milestone 7 may copy migrations into the install bundle).