# Cấu hình Meta / Facebook (Milestone 3)

Backend gọi **Meta Graph API** chính thức. Không scrape Facebook, không lưu mật khẩu người dùng.

**Phiên bản Graph API dùng trong code:** `v27.0` (cấu hình bằng `META_GRAPH_API_VERSION`). Đã đối chiếu tài liệu Pages API / Facebook Login tại thời điểm triển khai Milestone 3.

## Quyền (permissions)

Theo tài liệu Page Feed, để đăng với **Page access token** cần:

- `pages_show_list`
- `pages_read_engagement`
- `pages_manage_posts`

Người dùng phải thực hiện được task `CREATE_CONTENT` trên Page.

App ở **Development mode** chỉ đăng được lên Page mà admin/tester/developer của app quản lý. Production + App Review là việc riêng trước khi dùng Page thật rộng.

## 1. Tạo Meta app

1. Mở [Meta for Developers](https://developers.facebook.com/).
2. Tạo app (loại phù hợp với Facebook Login + Pages).
3. Thêm sản phẩm **Facebook Login**.
4. Facebook Login → Settings → **Valid OAuth Redirect URIs**:

   `http://127.0.0.1:3789/api/auth/meta/callback`

   Phải khớp `META_REDIRECT_URI` / cổng backend.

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

1. `POST /api/auth/meta/start` → mở `authorizationUrl` trên trình duyệt.
2. Facebook chuyển về `/api/auth/meta/callback` (backend đổi `code` lấy user token, rồi long-lived token theo luồng Login).
3. `GET /api/pages` — danh sách Page **không** gồm token.
4. `POST /api/pages/select` `{ "facebookPageId": "..." }` — Page token lưu Windows Credential Manager; SQLite chỉ có `token_ref`.

## 4. Đăng bài (thủ công, Milestone 3)

- Text: Graph `POST /{page-id}/feed` với `message` ([Page Feed](https://developers.facebook.com/docs/graph-api/reference/page/feed/)).
- Một ảnh: Graph `POST /{page-id}/photos` với `url` (HTTPS công khai) và `caption` ([Page Photos](https://developers.facebook.com/docs/graph-api/reference/page/photos/)).

```http
POST /api/posts/:id/publish
```

Chỉ khi bài `pending` hoặc `failed`. Timeout sau khi request có thể đã rời máy → trạng thái `unknown`, **không** tự đăng lại.

Lịch tự động (local / Facebook) thuộc Milestone 4–5.