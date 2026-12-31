# Cấu hình Lark Base / Sheets

Nguồn lịch đăng bài mặc định là **Lark Base** trong Wiki: bảng **FB Page**, view **Content Master**. Vẫn đọc được spreadsheet Lark nếu bạn dán URL `/sheets/`. Tiện ích Chrome **không** chứa token.

Không công khai spreadsheet chỉ để cho dễ lập trình: dùng tài khoản có quyền sửa file, cấp quyền OAuth cho app của bạn.

## 1. Tạo ứng dụng trên Lark Open Platform

1. Mở [Lark Open Platform](https://open.larksuite.com/app).  
   Nếu công ty dùng **Feishu** (Trung Quốc): [open.feishu.cn](https://open.feishu.cn/app).
2. Tạo **Custom App** (ví dụ `facebook-publisher`).
3. **Credentials**: copy **App ID** và **App Secret** (không commit secret).
4. **Security** → Redirect URLs / Redirect URI: thêm **khớp từng ký tự**:

   `https://127.0.0.1:3789/api/auth/lark/callback`

   Nếu đổi `PORT` hoặc `LARK_REDIRECT_URI` trong `.env`, cập nhật URI trên Open Platform cho giống.

5. **Permissions / scopes** (bật rồi tạo phiên bản app nếu platform yêu cầu):

   - `sheets:spreadsheet` — đọc/ghi bảng tính mà tài khoản đã có quyền
   - `bitable:app` — đọc/ghi Base (FB Page / Content Master)
   - `wiki:wiki:readonly` — mở node Wiki để lấy `app_token` của Base
   - `drive:drive` — tải ảnh đính kèm trong Base
   - `offline_access` — cấp refresh token để backend chạy khi bạn không mở Chrome

6. Tạo version và **publish** app nội bộ nếu Open Platform bắt buộc mới OAuth được.

## 2. File `.env` trên máy

Trong thư mục gốc dự án, copy `.env.example` thành `.env`:

```env
LARK_APP_ID=cli_...
LARK_APP_SECRET=....
LARK_REDIRECT_URI=https://127.0.0.1:3789/api/auth/lark/callback
```

Feishu:

```env
LARK_OPEN_API_BASE=https://open.feishu.cn
LARK_ACCOUNTS_BASE=https://accounts.feishu.cn
```

Lark quốc tế giữ mặc định (`https://open.larksuite.com` và `https://accounts.larksuite.com`).

**Khởi động lại** `start-backend.bat` sau khi sửa `.env`.

## 3. Kết nối tài khoản (qua extension)

1. Backend đang chạy, dashboard đã ghép cặp (`pairing.txt`).
2. Tab **Lark Base** → **Kết nối Lark**. Sau khi thêm scope mới, **ngắt rồi kết nối lại** Lark.
3. Đăng nhập Lark, cấp quyền. Trình duyệt quay về trang “Lark connected”.
4. Token nằm trong **Windows Credential Manager**. SQLite chỉ lưu `token_ref` / metadata. API **không** trả token.

API tương đương:

```http
POST /api/auth/lark/start
GET  /api/auth/lark/callback
GET  /api/auth/lark/status
POST /api/auth/lark/disconnect
```

## 4. Base lịch bài (FB Page → Content Master)

Dán URL Wiki, ví dụ:

```text
https://<tenant>.larksuite.com/wiki/<node>?table=tbl...&view=vew...
```

Mặc định:

- Bảng: **`FB Page`**
- View: **`Content Master`**

Cột Content Master được map như sau:

| Cột Base | Dùng để |
|----------|---------|
| `Text` | nội dung bài viết |
| `Page Name` | chỉ đăng nếu Page nằm trong danh sách Page Facebook đã cấp quyền |
| `Publish Date` + `Publish Time` | giờ đăng, timezone mặc định `Asia/Ho_Chi_Minh` |
| `Status` | chỉ lấy bài `Done content`; sau khi vào lịch ghi `Scheduled`; sau khi đăng và qua giờ đăng ghi `Published` |
| `Media File` | ảnh hoặc video đính kèm; ưu tiên hơn `Media Link` |
| `Media Link` | dùng khi `Media File` trống; hỗ trợ ảnh và video |
| `Post link` | backend ghi link Facebook sau khi bài đã được tạo trên Facebook (hiện tại là lúc đăng thành công) |
| `Page Owner` | chỉ lấy bài có Page Owner trùng account Lark đang kết nối |
| `Publisher` | backend ghi account Lark sau khi đăng xong |

Trên dashboard: dán URL Wiki → bảng `FB Page` → view `Content Master` → **Kết nối / kiểm tra** → **Đồng bộ ngay**.

```http
POST /api/sheets/connect
{
  "spreadsheetUrl": "https://xxx.larksuite.com/wiki/NODE?table=tbl...&view=vew...",
  "sheetName": "FB Page",
  "viewName": "Content Master",
  "timezone": "Asia/Ho_Chi_Minh"
}
```

## 5. Spreadsheet lịch bài (tuỳ chọn)

Tab mặc định: **`Content Calendar`**. Hàng 1 đúng thứ tự:

`post_key`, `title`, `content`, `image_url`, `scheduled_at`, `publish_mode`, `status`, `facebook_post_id`, `published_at`, `error_message`

| Cột | Ý nghĩa |
|-----|---------|
| `post_key` | ID ổn định, không trùng, **không** dùng số hàng |
| `title` | Tiêu đề (có thể trống) |
| `content` | Nội dung bài (bắt buộc) |
| `image_url` | Trống = bài chữ; nếu có thì **HTTPS công khai** |
| `scheduled_at` | `YYYY-MM-DD HH:mm` theo timezone kết nối (mặc định `Asia/Ho_Chi_Minh`) |
| `publish_mode` | `local` (máy này đăng) hoặc `facebook` (chưa hỗ trợ lịch Meta) |
| `status` | Bạn để `pending`; backend ghi lại kết quả |
| `facebook_post_id` / `published_at` / `error_message` | Cột quản lý — backend ghi, đừng sửa tay khi đang đăng |

URL hợp lệ:

```text
https://<tenant>.larksuite.com/sheets/<token>
https://<tenant>.feishu.cn/sheets/<token>
```

Cũng chấp nhận token thô (chuỗi `sht…`). **Không** dùng Google Sheets. URL Wiki Base (`/wiki/...`) được hỗ trợ.

Trên dashboard: dán URL → tên tab → timezone → **Kết nối / kiểm tra** → **Đồng bộ ngay**.

```http
POST /api/sheets/connect
{
  "spreadsheetUrl": "https://xxx.larksuite.com/sheets/TOKEN",
  "sheetName": "Content Calendar",
  "timezone": "Asia/Ho_Chi_Minh"
}

POST /api/sheets/sync
{}
```

Sau mỗi lần sync (và sau khi đăng), backend **chỉ ghi** cột `status`, `facebook_post_id`, `published_at`, `error_message` theo `post_key`. Không ghi đè nội dung hay giờ bạn soạn.

Worker đồng bộ Sheet khoảng **60 giây**/lần khi backend chạy. Có thể bấm đồng bộ thủ công bất cứ lúc nào.

## 6. Quy tắc đồng bộ (tránh đăng nhầm)

- SQLite trên máy là hàng đợi; Sheet là nơi soạn.
- `post_key` trùng trong cùng một lần sync → cả nhóm bị từ chối.
- Bài đã `submitting` / `scheduled_on_facebook` / `published` / `unknown` mà bạn sửa nội dung hoặc giờ trên Sheet → `needs_review`, **không** tự đăng bản mới.

## 7. Lỗi thường gặp

| Hiện tượng | Nguyên nhân / cách xử |
|------------|------------------------|
| `LARK_OAUTH_NOT_CONFIGURED` | Thiếu App ID/Secret trong `.env`, chưa restart backend |
| Redirect mismatch / `20029` | URI trên Open Platform khác `LARK_REDIRECT_URI`. Máy này đang dùng HTTPS: `https://127.0.0.1:3789/api/auth/lark/callback` |
| `Lark connection failed` sau khi Authorize | Xem dòng mô tả bên dưới tiêu đề. Backend hiện ghi lỗi thật từ Lark, ví dụ redirect lệch hoặc code hết hạn |
| `SHEET_URL_INVALID` | Không phải link Lark/Feishu `/wiki/`, `/base/` hoặc `/sheets/` |
| `SHEET_TAB_NOT_FOUND` | Sai tên bảng/view (`FB Page` / `Content Master`) hoặc tên tab Sheet |
| `SHEET_HEADER_ERROR` | Hàng 1 sai tên hoặc sai thứ tự cột |
| `LARK_PERMISSION_DENIED` | Tài khoản OAuth không có quyền file đó |
| Token hết hạn / thiếu quyền Base | Tab Lark Base → kết nối lại sau khi bật scope mới |

Chi tiết kiến trúc: [architecture.md](./architecture.md).
