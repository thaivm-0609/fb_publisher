# Implementation plan

Source of truth: [facebook-publisher-architecture.md](../facebook-publisher-architecture.md).

## Milestone 1 — Monorepo and backend foundation

| Step | Task | Status |
|------|------|--------|
| 1 | `pnpm-workspace.yaml`, root `package.json`, `tsconfig.base.json` | Done |
| 2 | `packages/shared` — constants, types, minimal Zod schemas | Done |
| 3 | `apps/backend` — Fastify, Pino, config (Zod), bind `127.0.0.1` | Done |
| 4 | Drizzle schema for core tables + SQL migrations | Done |
| 5 | `GET /api/health` + DB connectivity check | Done |
| 6 | Vitest: config validation, health route | Done |

**Acceptance:** Backend starts on Windows; `GET http://127.0.0.1:3789/api/health` returns healthy status.

## Milestone 2 — Google Sheets

| Step | Task | Status |
|------|------|--------|
| 1 | Google OAuth (PKCE, `state`, token trong secret store) | Done |
| 2 | Parse spreadsheet URL | Done |
| 3 | Đọc worksheet, validate header/row, timezone | Done |
| 4 | Upsert posts + `needs_review` khi nguồn đổi sau khi đã gửi Meta | Done |
| 5 | Ghi cột quản lý theo `post_key` | Done |
| 6 | Lịch sử `sync_runs` | Done |

**Acceptance:** Connect / import / update một spreadsheet (test có mock Google; máy thật cần OAuth trong `docs/google-setup.md`).

## Upcoming (not started)

- **Milestone 3:** Meta OAuth and publishing.
- **Milestone 4:** Local scheduler.
- **Milestone 5:** Facebook-side scheduling.
- **Milestone 6:** Chrome extension.
- **Milestone 7:** Windows deployment hardening.