# Facebook Publisher

Phần mềm chạy **trên máy Windows** của bạn: đọc lịch đăng bài từ Google Sheet và đăng lên **một Trang Facebook**.

Hiện tại có **giao diện Chrome (bảng điều khiển)** + backend: Sheet, Page Facebook, đăng thủ công hoặc **đúng giờ local**. Chưa có lên lịch phía Facebook (`publish_mode=facebook`).

---

## Máy cần gì

- Windows 10 hoặc Windows 11
- Kết nối Internet (lần cài đầu tiên)
- Trình duyệt Chrome hoặc Edge

Không cần biết lập trình. Chỉ cần làm lần lượt theo số thứ tự, **không bỏ bước**.

---

## Bước 1 — Cài Node.js (chỉ làm một lần trên máy)

Node.js là phần mềm giúp Facebook Publisher chạy. Giống như cài Word trước khi mở file `.docx`.

1. Mở trình duyệt, vào: [https://nodejs.org](https://nodejs.org)
2. Tải bản **LTS** (ô màu xanh, bản ổn định).
3. Mở file vừa tải, bấm **Next** đến hết. Có thể để nguyên các tùy chọn mặc định.
4. **Khởi động lại máy** (quan trọng, để Windows nhận lệnh mới).

Kiểm tra đã cài xong:

1. Bấm phím Windows, gõ `cmd`, mở **Command Prompt**.
2. Gõ đúng dòng này rồi Enter:

   ```text
   node -v
   ```

3. Nếu hiện một dòng kiểu `v20...` hoặc `v22...` là thành công. Đóng cửa sổ đó.

Nếu báo lỗi kiểu “không nhận ra lệnh”, cài lại Node.js rồi khởi động lại máy.

---

## Bước 2 — Có thư mục dự án trên máy

Bạn cần thư mục `fb_publisher` (chứa các file như `install.bat`, `start-backend.bat`, `package.json`).

- Nếu ai đó đã copy sẵn thư mục này cho bạn: mở thư mục đó trong File Explorer.
- Nếu bạn tự tải từ Git: giải nén hoặc clone xong, mở đúng thư mục gốc (không phải thư mục con `apps`).

---

## Bước 3 — Cài đặt dự án (chỉ làm một lần, hoặc khi cập nhật)

1. Trong File Explorer, vào thư mục `fb_publisher`.
2. **Nhấp đúp** file `install.bat`.
3. Nếu Windows hỏi “Windows protected your PC”, chọn **More info** → **Run anyway**.
4. Đợi đến khi hiện chữ **Cài đặt xong** (có thể 1–3 phút).
5. Bấm phím bất kỳ để đóng cửa sổ.

Nếu thất bại: kiểm tra mạng, rồi chạy lại `install.bat`.

---

## Bước 4 — Khởi chạy

1. Trong cùng thư mục, **nhấp đúp** `start-backend.bat`.
2. **Để cửa sổ đen đó mở.** Đóng cửa sổ là tắt chương trình.
3. Mở Chrome hoặc Edge, dán vào thanh địa chỉ:

   ```text
   http://127.0.0.1:3789/api/health
   ```

4. Thành công khi trang hiện nội dung gần giống:

   ```text
   {"status":"ok","version":"0.1.0","database":"ok","uptimeSeconds":...}
   ```

`status` phải là `ok` và `database` phải là `ok`. Đó là tín hiệu máy chủ đang chạy trên máy bạn.

---

## Tắt chương trình

1. Quay lại cửa sổ đen của `start-backend.bat`.
2. Nhấn **Ctrl + C**.
3. Nếu hỏi có dừng không, gõ `Y` rồi Enter.
4. Đóng cửa sổ.

Chrome có thể đóng bất cứ lúc nào; **không** tự tắt máy chủ. Muốn đăng bài theo lịch (sau này), máy phải **bật**, đã **đăng nhập Windows**, và cửa sổ máy chủ (hoặc tiến trình tương đương) **đang chạy**.

---

## Lần sau dùng lại

Không cần cài Node.js hay chạy `install.bat` nữa.

1. Mở thư mục `fb_publisher`.
2. Nhấp đúp `start-backend.bat`.
3. Kiểm tra lại địa chỉ `http://127.0.0.1:3789/api/health`.

Chỉ chạy lại `install.bat` khi bạn nhận **bản cập nhật mới** của dự án, hoặc khi khởi chạy báo chưa cài đặt.

---

## Giờ đăng bài lấy từ đâu? (Google Sheet)

Thời điểm đăng **không** gõ trong code. Bạn ghi trên Google Sheet, cột **`scheduled_at`**.

Luồng chạy:

1. Bạn soạn bài trên Sheet (tab mặc định `Content Calendar`).
2. Backend **đọc Sheet khoảng mỗi 60 giây**, copy bài vào kho dữ liệu trên máy (SQLite).
3. Worker **khoảng mỗi 12 giây** so sánh giờ máy với `scheduled_at`.
4. Đến giờ (và chưa quá hạn trễ) thì **đăng lên Facebook Page** đã chọn.
5. Ghi ngược cột `status` / `facebook_post_id` / `published_at` / `error_message` lên Sheet.

Hàng 1 phải đúng tên cột (tiếng Anh, thứ tự này):

| A | B | C | D | E | F | G | H | I | J |
|---|---|---|---|---|---|---|---|---|---|
| `post_key` | `title` | `content` | `image_url` | **`scheduled_at`** | `publish_mode` | `status` | `facebook_post_id` | `published_at` | `error_message` |

Ví dụ:

| post_key | title | content | image_url | scheduled_at | publish_mode | status |
|----------|-------|---------|-----------|--------------|--------------|--------|
| POST001 | Tết | Chúc mừng năm mới | https://example.com/a.jpg | `2026-12-28 15:00` | `local` | `pending` |

Quy tắc:

- **`scheduled_at`:** `YYYY-MM-DD HH:mm` (ví dụ `2026-12-28 15:00`). Giờ theo timezone khi kết nối Sheet, mặc định **`Asia/Ho_Chi_Minh`**. Không dùng `28/12/2026`.
- **`publish_mode`:** ghi `local` thì máy bạn đăng đúng giờ. (`facebook` = lên lịch trên Facebook — chưa làm.)
- **`post_key`:** mã ổn định, không đổi, không trùng.
- **`status`:** để `pending`. Chương trình sẽ đổi thành `published` / `failed` / …
- Máy **bật**, đã đăng nhập Windows, **`start-backend.bat` đang chạy**, đã kết nối Google + chọn Page.

---

## Khi gặp lỗi

| Hiện tượng | Việc nên làm |
|------------|----------------|
| `install.bat` báo không tìm thấy Node.js | Cài Node.js LTS, **khởi động lại máy**, chạy lại `install.bat`. |
| Cửa sổ hiện rồi tắt ngay | Chạy lại; đọc dòng chữ đỏ. Thường do chưa chạy `install.bat`. |
| Trình duyệt không mở được `http://127.0.0.1:3789/api/health` | Chưa chạy `start-backend.bat`, hoặc đã đóng cửa sổ đen. Chạy lại rồi F5 trình duyệt. |
| Báo cổng 3789 đang được dùng | Đã có một cửa sổ chương trình đang chạy. Dùng cửa sổ đó, hoặc tắt cửa sổ cũ rồi chạy mới. |
| Trang health không có `"status":"ok"` | Chụp màn hình cửa sổ đen và trang trình duyệt, gửi cho người hỗ trợ kỹ thuật. |

Dữ liệu nội bộ (cơ sở dữ liệu, nhật ký) nằm ở:

```text
C:\Users\<tên-windows-của-bạn>\AppData\Local\FacebookPublisher\
```

Không xóa thư mục này trừ khi được hướng dẫn. File **pairing.txt** trong thư mục đó là mã ghép cặp với tiện ích Chrome.

---

## Cài tiện ích Chrome (bảng điều khiển)

1. Chạy backend (`start-backend.bat`) — **giữ cửa sổ đen mở**.
2. Chạy `install.bat` (hoặc `build-extension.bat`) để tạo thư mục unpacked.

3. Chrome → `chrome://extensions` → bật **Developer mode** → **Load unpacked** → chọn:

   `apps\extension\.output\chrome-mv3`

   Khi sửa code giao diện: `pnpm dev:extension` rồi Reload trên chrome://extensions.
4. Mở popup Facebook Publisher → **Mở dashboard**.
5. Dán mã trong `%LOCALAPPDATA%\FacebookPublisher\pairing.txt` vào ô **Mã pairing** → Lưu và kết nối.
6. Dùng các tab: Google Sheet, Facebook, Bài viết.

Tiện ích **không** chứa token Google/Facebook.

---

## Chương trình đang làm được gì / chưa làm được gì

**Đã có (giai đoạn 1–4 và giao diện Chrome)**

- Cài và chạy máy chủ trên Windows
- Kiểm tra sức khỏe tại `/api/health`
- Lưu dữ liệu trên máy (SQLite)
- Kết nối Google (OAuth), gắn một spreadsheet, đồng bộ bài viết, ghi cột trạng thái
- Kết nối Facebook, chọn một Page, đăng thủ công bài chữ hoặc một ảnh
- Lịch **local**: backend tự đăng khi đến giờ (máy bật, đã đăng nhập, có mạng). Đóng Chrome không dừng backend.

Hướng dẫn: [docs/google-setup.md](./docs/google-setup.md), [docs/meta-setup.md](./docs/meta-setup.md).

**Chưa có**

- Lên lịch phía Facebook (`publish_mode=facebook`)

Khi các phần đó xong, README này sẽ được cập nhật thêm nút và màn hình cụ thể.

---

## Dành cho người cài hộ (kỹ thuật)

Yêu cầu: Node.js 20+, pnpm 9 (qua Corepack).

```bat
corepack enable
corepack prepare pnpm@9.15.0 --activate
pnpm install
pnpm --filter @facebook-publisher/shared build
pnpm --filter @facebook-publisher/backend build
pnpm start:backend
```

Chế độ phát triển (tự nạp lại khi sửa code): `pnpm dev:backend`.

Kiểm tra: `pnpm test` và `pnpm typecheck`.

Cấu hình mẫu: file `.env.example`. Máy chủ chỉ lắng nghe `127.0.0.1`, cổng mặc định `3789`.

Google Sheets (sau khi có Client ID trong `.env`):

```http
POST /api/auth/google/start
GET  /api/auth/google/callback   (Google chuyển hướng về đây)
GET  /api/auth/google/status
GET  /api/sheets
POST /api/sheets/connect
POST /api/sheets/sync
```

Meta / Facebook (sau khi có App ID trong `.env`):

```http
POST /api/auth/meta/start
GET  /api/auth/meta/callback
GET  /api/auth/meta/status
GET  /api/pages
POST /api/pages/select
GET  /api/posts
POST /api/posts/:id/publish
GET  /api/status
```

Tài liệu: [docs/google-setup.md](./docs/google-setup.md), [docs/meta-setup.md](./docs/meta-setup.md), [facebook-publisher-architecture.md](./facebook-publisher-architecture.md).
