# Architecture (summary)

Source of truth chi tiết: [facebook-publisher-architecture.md](../facebook-publisher-architecture.md). **Planner hiện tại là Lark Sheets** (không còn Google Sheets). Quyết định: [decisions.md](./decisions.md). Kế hoạch: [implementation-plan.md](./implementation-plan.md).

## Tổng quan

```text
Chrome extension (dashboard)
        |
        |  127.0.0.1 + X-Pairing-Secret
        v
Node backend (Fastify)
  Lark OAuth + Sheets API     Meta Graph API
  SyncService → SQLite posts  Publisher + local scheduler
        |
        v
Lark spreadsheet (soạn lịch)     Facebook Page (đăng)
```

- **Extension (WXT + React):** bảng điều khiển. Không token, không gọi Lark/Meta trực tiếp.
- **Backend:** OAuth, đọc/ghi Lark Sheet, đăng Facebook, worker sync (~60s) và scheduler (~12s), SQLite.
- **packages/shared:** Zod schemas dùng chung.

Dữ liệu runtime: `%LOCALAPPDATA%\FacebookPublisher\` (`app.db`, `logs`, `pairing.txt`).

## Luồng nội dung

1. Người dùng soạn hàng trên tab `Content Calendar` (cột A–J cố định).
2. Sync đọc grid, validate, upsert SQLite theo `post_key`.
3. Scheduler claim bài `pending` + `publish_mode=local` đã đến hạn.
4. Publisher gọi Graph; ghi `publish_attempts`.
5. Ghi ngược Sheet cột G–J. SQLite vẫn là nguồn sự thật nếu ghi Sheet lỗi.

## Bảo mật local API

- Bind `127.0.0.1` only.
- Pairing secret; CORS `chrome-extension://`.
- Callback OAuth (`/api/auth/lark/callback`, `/api/auth/meta/callback`) và `/api/health` không cần pairing.

## Phạm vi hiện tại

Đã có: M1 backend, M2 Lark, M3 Meta, M4 lịch local, M6 extension.

Chưa: M5 lịch Facebook-side, M7 đóng gói Windows.
