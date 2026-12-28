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

## Milestone 2 — Spreadsheet planner (Lark Sheets)

| Step | Task | Status |
|------|------|--------|
| 1 | Lark OAuth (`state`, token trong secret store) | Done |
| 2 | Parse spreadsheet URL | Done |
| 3 | Đọc worksheet, validate header/row, timezone | Done |
| 4 | Upsert posts + `needs_review` khi nguồn đổi sau khi đã gửi Meta | Done |
| 5 | Ghi cột quản lý theo `post_key` | Done |
| 6 | Lịch sử `sync_runs` | Done |

**Acceptance:** Connect / import / update một Lark spreadsheet (test có mock; máy thật cần OAuth trong `docs/lark-setup.md`). Google Sheets đã được thay bằng Lark (cùng hợp đồng cột A–J).

## Milestone 3 — Meta integration

| Step | Task | Status |
|------|------|--------|
| 1 | Meta OAuth (`state`, code exchange, long-lived user token) | Done |
| 2 | `GET /me/accounts`, chọn 1 Page, Page token trong secret store | Done |
| 3 | Text: `POST /{page-id}/feed` (Graph `v27.0`) | Done |
| 4 | Ảnh: `POST /{page-id}/photos` (`url` + `caption`) | Done |
| 5 | `publish_attempts` + `facebook_post_id`; `failed` vs `unknown` | Done |

**Acceptance:** Test Page (OAuth thật) hoặc mock Graph nhận bài text và bài 1 ảnh. Không tự retry `unknown`.

## Milestone 4 — Local scheduler

| Step | Task | Status |
|------|------|--------|
| 1 | Atomic claim (`pending` + `publish_mode=local` → `submitting` + lock) | Done |
| 2 | Due-job polling worker (SQLite, not in-memory timers as job store) | Done |
| 3 | Local publish + media download (SSRF limits) | Done |
| 4 | Stale `submitting` recovery | Done |
| 5 | `failed` vs `unknown`; no auto-retry of unknown | Done |
| 6 | Write managed Sheet columns after confirmed result | Done |
| 7 | Overdue policy / max lateness → `needs_review` | Done |

**Acceptance:** Due `local` posts publish while backend runs (Chrome can be closed). Tests cover double-claim, lateness, stale recovery, Sheet write-back.

## Milestone 6 — Chrome Extension

| Step | Task | Status |
|------|------|--------|
| 1 | WXT + React (popup + options dashboard) | Done |
| 2 | Pairing secret (`pairing.txt` + header `X-Pairing-Secret`) | Done |
| 3 | Dashboard, Lark Sheet, Facebook, Posts, Settings, Logs | Done |
| 4 | Loading / empty / error / disconnected | Done |

**Acceptance:** User operates connect/sync/select Page/publish from the extension. Facebook-side scheduling (M5) is still out of scope.

## Upcoming (not started)

- **Milestone 5:** Facebook-side scheduling.
- **Milestone 7:** Windows deployment hardening.