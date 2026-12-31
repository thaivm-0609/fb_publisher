# Facebook Publisher

Phần mềm chạy **trên máy Windows**: đọc lịch đăng bài từ **Lark Base** (bảng FB Page, view Content Master) và đăng lên **một Trang Facebook**.

Bạn dùng **tiện ích Chrome** làm bảng điều khiển. Máy chủ (backend) chạy trên máy bạn, tự đồng bộ Sheet và đăng bài đúng giờ (`publish_mode=local`) khi Windows đang bật và backend đang chạy.

**Chưa có:** lên lịch phía Facebook (`publish_mode=facebook`).

---

## Máy cần gì

- Windows 10 hoặc Windows 11
- Internet
- Chrome hoặc Edge
- Tài khoản **Lark** (hoặc Feishu) có quyền sửa spreadsheet
- Tài khoản Facebook quản lý **một Page** dùng để test/đăng

Không cần biết lập trình. Làm lần lượt theo số thứ tự, **không bỏ bước**.

---

## Bước 1 — Cài Node.js (một lần)

1. Vào [https://nodejs.org](https://nodejs.org), tải bản **LTS**.
2. Cài đặt (Next đến hết), rồi **khởi động lại máy**.
3. Mở Command Prompt, gõ `node -v`. Thấy `v20…`, `v22…`, `v24…` hoặc `v26…` là được (bản **LTS** khuyến nghị).
4. **Node 25 trở lên** (ví dụ `v26.15.1`) **không kèm `corepack`** — bình thường. `install.bat` sẽ tự cài `corepack` hoặc `pnpm` qua `npm`.

---

## Bước 2 — Thư mục dự án

Cần thư mục gốc `fb_publisher` (có `install.bat`, `start-backend.bat`, `package.json`). Mở đúng thư mục này, không phải thư mục con `apps`.

---

## Bước 3 — Cài đặt dự án (một lần, hoặc khi cập nhật)

1. Nhấp đúp `install.bat` (thực chất chạy `install.ps1` — ổn định trên Windows 11).
2. Nếu Windows chặn: **More info** → **Run anyway**.
3. Đợi **Cai dat xong**. File này cũng biên dịch tiện ích Chrome.

Khi nhận bản cập nhật mới, chạy lại `install.bat`.

---

## Bước 4 — Chạy máy chủ

1. Nhấp đúp `start-backend.bat`. **Để cửa sổ đen mở.**
2. Trình duyệt mở:

   ```text
   http://127.0.0.1:3789/api/health
   ```

3. Thành công khi JSON có `"status":"ok"` và `"database":"ok"`. Có thể thấy `"pairingRequired":true` — bình thường.

Tắt: cửa sổ đen → **Ctrl + C**. Đóng Chrome **không** tắt máy chủ.

---

## Bước 5 — Cài tiện ích Chrome

1. Backend đang chạy.
2. Chrome → `chrome://extensions` → bật **Developer mode** → **Load unpacked** → chọn:

   `apps\extension\.output\chrome-mv3`

   (Nếu chưa có thư mục này: chạy `install.bat` hoặc `build-extension.bat`.)

3. Bấm icon **Facebook Publisher** → **Mở dashboard**.
4. Mở file `%LOCALAPPDATA%\FacebookPublisher\pairing.txt`, copy mã, dán vào **Mã pairing** → **Lưu và kết nối**.

Tiện ích **không** chứa token Lark hay Facebook.

Khi sửa code giao diện: `pnpm dev:extension` rồi Reload trên `chrome://extensions`.

---

## Bước 6 — Kết nối Lark Base

Chi tiết Open Platform: [docs/lark-setup.md](./docs/lark-setup.md).

Tóm tắt:

1. Tạo Custom App trên [Lark Open Platform](https://open.larksuite.com/app), thêm redirect:

   `https://127.0.0.1:3789/api/auth/lark/callback`

2. Copy App ID / App Secret vào file `.env` ở thư mục gốc `fb_publisher` (xem `.env.example`). **Khởi động lại** `start-backend.bat` (Ctrl+C rồi mở lại).
3. Dashboard → tab **Lark Base** → **Kết nối Lark** → đăng nhập và cấp quyền trên trình duyệt. Popup chỉ hiện **Lark: OK** sau bước này (khai báo `.env` một mình **chưa** đủ). Bật thêm scope `bitable:app`, `wiki:wiki:readonly`, `drive:drive` rồi kết nối lại nếu app Lark đã tạo trước đó.
4. Dán URL Wiki Base dạng `https://….larksuite.com/wiki/…`.
5. Bảng `FB Page`, view `Content Master` → **Kết nối / kiểm tra** → **Đồng bộ ngay**.

---

## Bước 7 — Kết nối Facebook Page

Chi tiết: [docs/meta-setup.md](./docs/meta-setup.md).

1. Tạo Meta app, thêm Facebook Login, redirect:

   `https://fb-publisher.lvh.me:3789/api/auth/meta/callback` (Meta bắt **https** và **tên miền**, không nhận IP `127.0.0.1` — chạy `scripts\setup-local-https.ps1`. Health/extension vẫn dùng `https://127.0.0.1:3789`)

2. Điền `META_APP_ID` / `META_APP_SECRET` vào `.env`, khởi động lại backend.
3. Dashboard → tab **Facebook** → **Kết nối / cấp lại quyền Facebook** → chọn **một** Page.

App Development mode chỉ đăng được Page mà admin/tester của app quản lý.

---

## Giờ đăng bài lấy từ đâu?

Bạn soạn trên **Lark Base**, view **Content Master**: `Text`, `Page Name`, `Publish Date`, `Publish Time`, `Status`, `Media File` / `Media Link`, `Page Owner`. Cột `Format` không dùng. Backend chỉ lấy bài `Done content` đúng Page Owner và Page Name có quyền, rồi đăng khi đến giờ.

Nếu dùng spreadsheet thay cho Base, hàng 1 phải đúng tên cột, đúng thứ tự:

| A | B | C | D | E | F | G | H | I | J |
|---|---|---|---|---|---|---|---|---|---|
| `post_key` | `title` | `content` | `image_url` | **`scheduled_at`** | `publish_mode` | `status` | `facebook_post_id` | `published_at` | `error_message` |

| post_key | title | content | image_url | scheduled_at | publish_mode | status |
|----------|-------|---------|-----------|--------------|--------------|--------|
| POST001 | Tết | Chúc mừng năm mới | https://example.com/a.jpg | `2026-12-28 15:00` | `local` | `pending` |

- **`scheduled_at`:** `YYYY-MM-DD HH:mm`, timezone mặc định `Asia/Ho_Chi_Minh`. Không dùng `28/12/2026`.
- **`publish_mode`:** `local` = máy này đăng. `facebook` = chưa hỗ trợ.
- **`post_key`:** mã ổn định, không trùng, không đổi.
- **`image_url`:** trống = bài chữ; nếu có thì HTTPS công khai (không localhost).
- **`status`:** để `pending`; chương trình ghi lại `published` / `failed` / …
- Máy bật, đã đăng nhập Windows, `start-backend.bat` đang chạy, đã nối Lark + chọn Page.

SQLite trên máy là hàng đợi đăng bài. Sheet là nơi soạn lịch; backend chỉ ghi ngược các cột G–J.

---

## Lần sau dùng lại

1. `start-backend.bat`
2. Mở extension (đã load unpacked)
3. Kiểm tra dashboard đã kết nối

Không cần cài lại Node hay `install.bat`, trừ khi cập nhật dự án.

---

## Khi gặp lỗi

| Hiện tượng | Việc nên làm |
|------------|----------------|
| `install.bat` in hàng loạt `'cho'`, `'ho'`, `'pnpm' is not recognized` (thường **Windows 11**) | `cmd.exe` đọc file `.bat` **sai khi file chỉ có xuống dòng kiểu Linux (LF)** — hay gặp sau khi copy từ Git/ZIP hoặc sửa bằng editor mặc định LF. **Cách 1:** cập nhật bản mới (file `install.bat` chỉ gọi `install.ps1`; logic nằm trong `.ps1`). **Cách 2:** trong thư mục `fb_publisher`, chuột phải `install.ps1` → **Run with PowerShell** (hoặc `powershell -ExecutionPolicy Bypass -File install.ps1`). **Cách 3:** tải lại repo có `.gitattributes` để `.bat` luôn là CRLF. |
| `corepack is not recognized` (Node `v26…`, `v25…`) | Cập nhật code mới (`scripts/ensure-pnpm.ps1`) rồi chạy lại `install.bat`. Hoặc một lần: `npm install -g pnpm@9.15.0` trong Command Prompt, sau đó `install.bat`. |
| `node-gyp` / `Could not find any Visual Studio` khi `pnpm install` | Gói SQLite cũ không có bản build sẵn cho Node 26 → bị buộc biên dịch C++. **Cập nhật code mới** (đã nâng `better-sqlite3` 12+) rồi chạy lại `install.bat`, hoặc cài **Node.js LTS v22/v24** thay vì v26. Cách cuối: cài [Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/) với workload **Desktop development with C++**. |
| `install.bat` không thấy Node.js | Cài Node LTS, khởi động lại máy, chạy lại. |
| Cửa sổ đen tắt ngay | Chạy lại; đọc dòng đỏ. Thường chưa `install.bat`. |
| Không mở được `/api/health` | Chưa chạy / đã đóng `start-backend.bat`. |
| Cổng 3789 đang dùng | Đã có backend khác. Dùng cửa sổ đó hoặc tắt rồi chạy mới. |
| Extension: backend chưa chạy | Chạy `start-backend.bat`, bấm Làm mới. |
| Extension: cần mã pairing | Dán nội dung `pairing.txt` trong `%LOCALAPPDATA%\FacebookPublisher\`. |
| Popup: **Lark/Facebook: chưa** nhưng backend OK | Bình thường nếu chưa bấm đăng nhập OAuth trên dashboard. `.env` ≠ đã kết nối tài khoản. |
| Lark báo chưa cấu hình / `LARK_OAUTH_NOT_CONFIGURED` | Thiếu key trong `.env` đúng thư mục gốc, hoặc chưa restart backend sau khi sửa `.env`. |
| URL Lark không nhận | Phải là `/wiki/…`, `/base/…` hoặc `/sheets/…` trên larksuite.com hoặc feishu.cn, không phải Google. |
| Facebook không đăng được | App Development: chỉ Page của admin/tester. Ảnh phải HTTPS công khai. |

Dữ liệu nội bộ:

```text
C:\Users\<tên-windows>\AppData\Local\FacebookPublisher\
```

Gồm `app.db`, `logs`, `pairing.txt`. Không xóa trừ khi được hướng dẫn.

---

## Chương trình đang làm được gì

- Máy chủ local, SQLite, health `/api/health`
- Tiện ích Chrome: dashboard, pairing
- Lark OAuth, gắn Base FB Page / Content Master (hoặc spreadsheet), đồng bộ, ghi cột trạng thái nếu có
- Facebook OAuth, chọn một Page, đăng chữ, một ảnh hoặc một video
- Lịch **local** khi backend chạy

**Chưa có:** `publish_mode=facebook` (lên lịch trên Facebook).

---

## Dành cho người cài hộ (kỹ thuật)

Node.js 20+ (LTS khuyến nghị), pnpm 9.15.0. Node 25+: `npm install -g corepack` hoặc `npm install -g pnpm@9.15.0` nếu cài tay.

```bat
corepack enable
corepack prepare pnpm@9.15.0 --activate
pnpm install
pnpm --filter @facebook-publisher/shared build
pnpm --filter @facebook-publisher/backend build
pnpm --filter @facebook-publisher/extension build
pnpm start:backend
```

Phát triển: `pnpm dev:backend`, `pnpm dev:extension`. Kiểm tra: `pnpm test`, `pnpm typecheck`.

Backend chỉ lắng nghe `127.0.0.1:3789`. Cấu hình: `.env.example`.

```http
POST /api/auth/lark/start
GET  /api/auth/lark/callback
GET  /api/auth/lark/status
POST /api/auth/lark/disconnect
GET  /api/sheets
POST /api/sheets/connect
POST /api/sheets/sync

POST /api/auth/meta/start
GET  /api/auth/meta/callback
GET  /api/auth/meta/status
GET  /api/pages
POST /api/pages/select
GET  /api/posts
POST /api/posts/:id/publish
POST /api/posts/:id/cancel
GET  /api/dashboard
GET  /api/status
GET  /api/logs
GET  /api/settings
PATCH /api/settings
```

Tài liệu: [docs/lark-setup.md](./docs/lark-setup.md), [docs/meta-setup.md](./docs/meta-setup.md), [docs/architecture.md](./docs/architecture.md), [facebook-publisher-architecture.md](./facebook-publisher-architecture.md).
