# Cấu hình Google Sheets (Milestone 2)

Backend gọi Google Sheets API. Tiện ích Chrome **không** chứa token. Không công khai spreadsheet chỉ để cho dễ lập trình.

## 1. Tạo dự án Google Cloud

1. Mở [Google Cloud Console](https://console.cloud.google.com/).
2. Tạo project mới (ví dụ `facebook-publisher`).
3. Bật **Google Sheets API** (APIs & Services → Library).

## 2. OAuth consent screen

1. APIs & Services → **OAuth consent screen**.
2. User type: **External**, Publishing status: **Testing** là đủ cho máy của bạn.
3. App name, email hỗ trợ, developer contact: điền thông tin của bạn.
4. Scopes: thêm  
   `https://www.googleapis.com/auth/spreadsheets`  
   (đọc/ghi các spreadsheet mà tài khoản Google của bạn đã có quyền; không dùng spreadsheet công khai).
5. **Test users**: thêm Gmail bạn sẽ dùng để kết nối.

Khi đưa ra ngoài nhóm test, Google có thể yêu cầu xác minh ứng dụng.

## 3. OAuth client (Desktop / loopback)

1. Credentials → **Create credentials** → **OAuth client ID**.
2. Application type: **Desktop app** (hoặc Web app với redirect loopback).
3. Authorized redirect URI phải **khớp từng ký tự**:

   `http://127.0.0.1:3789/api/auth/google/callback`

   Nếu đổi `PORT` hoặc `GOOGLE_REDIRECT_URI` trong `.env`, cập nhật URI này cho giống.

4. Copy **Client ID**. Desktop client thường có **Client secret** — lưu vào `.env`, không commit.

## 4. File `.env` trên máy

Trong thư mục gốc dự án, copy `.env.example` thành `.env` rồi điền:

```env
GOOGLE_CLIENT_ID=....apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=....
GOOGLE_REDIRECT_URI=http://127.0.0.1:3789/api/auth/google/callback
```

Khởi động lại backend sau khi sửa `.env`.

## 5. Kết nối tài khoản

1. Chạy backend (`start-backend.bat` hoặc `pnpm dev:backend`).
2. Gọi:

   `POST http://127.0.0.1:3789/api/auth/google/start`

3. Mở `authorizationUrl` trong trình duyệt, đăng nhập Google, cấp quyền.
4. Google chuyển về `/api/auth/google/callback`. Backend đổi `code` lấy token (PKCE + kiểm tra `state`).
5. Token nằm trong **Windows Credential Manager** (qua keytar), SQLite chỉ lưu `token_ref` / metadata. API không trả token.

## 6. Spreadsheet

Tab mặc định: `Content Calendar`. Cột bắt buộc (hàng 1):

`post_key`, `title`, `content`, `image_url`, `scheduled_at`, `publish_mode`, `status`, `facebook_post_id`, `published_at`, `error_message`

- `post_key`: ID ổn định, không dùng số hàng.
- `scheduled_at`: `YYYY-MM-DD HH:mm` theo timezone (mặc định `Asia/Ho_Chi_Minh`), không dùng ngày kiểu `26/12/2026`.
- `publish_mode`: `local` hoặc `facebook`.
- `image_url`: để trống = bài chỉ chữ; nếu có thì phải là HTTPS công khai (không localhost).

Kết nối và đồng bộ:

```http
POST /api/sheets/connect
{ "spreadsheetUrl": "https://docs.google.com/spreadsheets/d/ID/edit", "sheetName": "Content Calendar", "timezone": "Asia/Ho_Chi_Minh" }

POST /api/sheets/sync
{}
```

Backend ghi ngược chỉ các cột quản lý: `status`, `facebook_post_id`, `published_at`, `error_message`. Không ghi đè nội dung / lịch do bạn soạn.

Nếu bài đã `published` / `scheduled_on_facebook` / `submitting` / `unknown` mà Sheet đổi nội dung hoặc giờ, hàng chuyển `needs_review` — không đăng lần hai im lặng.