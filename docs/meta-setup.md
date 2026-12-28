# Cấu hình Meta / Facebook

Backend gọi **Meta Graph API** chính thức. Không scrape Facebook, không lưu mật khẩu. Tiện ích Chrome **không** chứa token.

**Phiên bản Graph API:** `v27.0` (`META_GRAPH_API_VERSION`). Đã đối chiếu Pages API / Facebook Login khi triển khai.

## Quyền (permissions)

Đăng bằng **Page access token** cần:

- `pages_show_list`
- `pages_read_engagement`
- `pages_manage_posts`

Người dùng phải có task `CREATE_CONTENT` trên Page.

App **Development mode** chỉ đăng được Page mà admin / tester / developer của app quản lý. Đưa ra Page thật rộng cần App Review + Live mode (việc riêng).

## 1. Tạo Meta app

1. Mở [Meta for Developers](https://developers.facebook.com/).
2. Tạo app (Facebook Login + Pages).
3. Thêm sản phẩm **Facebook Login**.
4. Facebook Login → Settings → **Valid OAuth Redirect URIs**:

   `http://127.0.0.1:3789/api/auth/meta/callback`

   Phải khớp `META_REDIRECT_URI` và cổng backend.

5. Settings → Basic: copy **App ID** và **App Secret**. Không commit secret.

## 2. File `.env`

```env
META_APP_ID=
META_APP_SECRET=
META_REDIRECT_URI=http://127.0.0.1:3789/api/auth/meta/callback
META_GRAPH_API_VERSION=v27.0
```

Khởi động lại backend.

## 3. Kết nối và chọn Page

**Qua extension:** tab **Facebook** → kết nối / cấp lại quyền → **Tải lại danh sách Page** → **Chọn** đúng một Page.

API:

```http
POST /api/auth/meta/start
GET  /api/auth/meta/callback
GET  /api/auth/meta/status
GET  /api/pages
POST /api/pages/select
{ "facebookPageId": "..." }
POST /api/auth/meta/disconnect
```

Callback đổi `code` lấy user token, rồi long-lived token. `GET /api/pages` **không** trả token. Page token lưu Windows Credential Manager; SQLite chỉ có `token_ref`.

## 4. Đăng bài

- Chữ: Graph `POST /{page-id}/feed` với `message` ([Page Feed](https://developers.facebook.com/docs/graph-api/reference/page/feed/)).
- Một ảnh: `POST /{page-id}/photos` với `url` HTTPS công khai và `caption` ([Page Photos](https://developers.facebook.com/docs/graph-api/reference/page/photos/)). Ảnh được backend tải về (chặn IP nội bộ) rồi upload.

**Thủ công:** tab **Bài viết** → **Đăng ngay**, hoặc:

```http
POST /api/posts/:id/publish
```

Chỉ khi bài `pending` hoặc `failed`. Timeout sau khi request đã rời máy → `unknown`, **không** tự đăng lại.

**Lịch local:** `publish_mode=local` trên Lark Sheet. Backend đang chạy sẽ đăng khi đến `scheduled_at` (máy bật, đã đăng nhập, có mạng). Đóng Chrome không dừng lịch.

**Chưa có:** `publish_mode=facebook` (Facebook tự đăng sau khi submit lịch).

Hủy bài còn `pending`: **Hủy** trên dashboard hoặc `POST /api/posts/:id/cancel`.
