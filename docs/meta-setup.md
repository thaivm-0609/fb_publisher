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

1. Mở [Meta for Developers](https://developers.facebook.com/) → **My Apps** → **Create App**.
2. Khi chọn **use case** (bước Use cases):
   - Bấm tab **All** (không chỉ **Featured**).
   - Chọn **Manage everything on your Page** / **Quản lý mọi thứ trên Trang của bạn** — đúng với app đăng bài lên Page.
   - **Không** cần (và thường **không chọn được**) use case **Authenticate and request data from users with Facebook Login**: Meta coi nó **không tương thích** với use case Pages. Đó là lý do bạn **không thấy Authenticate** trong list sau khi đã chọn Pages.
3. Sau khi tạo app, Meta thường tự thêm **Facebook Login for Business** — dùng mục này để khai báo callback (xem mục B bên dưới), không tìm use case Authenticate.
4. **Use case không xóa được.** Nếu lỡ tạo app không có Pages / không có Login for Business, tạo **app Meta mới** và chọn **Manage everything on your Page** ngay từ đầu.

### Chỗ nhập callback URL (giao diện Meta mới, ~2024+)

Meta **không** còn mục **Add product → Facebook Login** như tutorial cũ. Làm theo một trong hai đường:

**A — App chỉ có use case “Facebook Login” (consumer, hiếm với project này)**

Chỉ khi trong **Use cases** bạn thấy dòng **Authenticate and request data from users with Facebook Login** → **Customize** → **Facebook Login** → **Settings** → **Valid OAuth Redirect URIs**.

**B — App đăng Page (khuyến nghị — hầu hết trường hợp của bạn)**

1. Menu trái tìm **Facebook Login for Business** (đôi khi nằm dưới **Products** hoặc trong **Dashboard**).
2. Vào **Settings** (hoặc **Configurations** rồi chọn configuration mặc định → phần OAuth).
3. **Client OAuth settings** → **Valid OAuth Redirect URIs** → dán **một dòng** (bắt buộc **https** với Facebook Login for Business):

   ```text
   https://fb-publisher.lvh.me:3789/api/auth/meta/callback
   ```

4. Bật **Client OAuth login** và **Web OAuth login** = **Yes** (nếu có).
5. **Save changes**.

Nếu không thấy **Facebook Login for Business**: **Use cases** → **Add use cases** → tab **All** → thêm **Manage everything on your Page**, lưu và tải lại trang app.

### App Domains / Site URL (bắt buộc với Facebook Login)

Facebook Login kiểm tra **tên miền**. IP `127.0.0.1` và `localhost` thường bị từ chối hoặc lưu được trên form nhưng OAuth vẫn báo **Can't load URL**.

Sau khi chạy `scripts\setup-local-https.ps1`, hostname local là `fb-publisher.lvh.me` (DNS công khai trỏ về `127.0.0.1`):

1. **App settings** → **Basic** → **App Domains:** `fb-publisher.lvh.me`
2. **Add platform** → **Website** → **Site URL:** `https://fb-publisher.lvh.me:3789/`
3. Xóa domain cũ `127.0.0.1` / `localhost` nếu còn.
4. **Save changes**.

### Meta bắt HTTPS — backend local phải bật TLS

App đăng Page dùng **Facebook Login for Business**; ô redirect **không chấp nhận** `http://...`. Backend mặc định chỉ `http` — cần một lần thiết lập HTTPS:

1. Trong thư mục gốc `fb_publisher`, chạy (PowerShell):

   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts\setup-local-https.ps1
   ```

   (Khuyến nghị cài trước: `winget install FiloSottile.mkcert` để trình duyệt tin chứng chỉ.)

2. Khởi động lại `start-backend.bat`. Mở health:
   - `https://127.0.0.1:3789/api/health` (extension / kiểm tra máy chủ)
   - `https://fb-publisher.lvh.me:3789/api/health` (hostname Meta sẽ redirect về)
3. Extension → **Địa chỉ backend**: `https://127.0.0.1:3789` → **Lưu và kết nối**
4. URL trên Meta phải **trùng** `META_REDIRECT_URI` trong `.env`:

   ```text
   https://fb-publisher.lvh.me:3789/api/auth/meta/callback
   ```

**Lưu ý:** Backend vẫn lắng nghe `127.0.0.1`. Trình duyệt mở `fb-publisher.lvh.me` vì DNS (hoặc file hosts) trỏ hostname đó về `127.0.0.1`. Giữ hostname này thống nhất trên Meta và `META_REDIRECT_URI`.

### App ID / Secret

**App settings** → **Basic** → copy **App ID** và **App Secret** vào `.env`. Không commit secret.

## 2. File `.env`

```env
META_APP_ID=
META_APP_SECRET=
TLS_CERT_PATH=C:\Users\YOU\AppData\Local\FacebookPublisher\certs\localhost.pem
TLS_KEY_PATH=C:\Users\YOU\AppData\Local\FacebookPublisher\certs\localhost-key.pem
META_REDIRECT_URI=https://fb-publisher.lvh.me:3789/api/auth/meta/callback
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
- Một video: backend tải `Media File` / `Media Link` rồi `POST /{page-id}/videos` ([Page Videos](https://developers.facebook.com/docs/graph-api/reference/page/videos/)). File lớn hơn 20 MB dùng upload theo từng phần.

**Thủ công:** tab **Bài viết** → **Đăng ngay**, hoặc:

```http
POST /api/posts/:id/publish
```

Chỉ khi bài `pending` hoặc `failed`. Timeout sau khi request đã rời máy → `unknown`, **không** tự đăng lại.

**Lịch local:** `publish_mode=local` trên Lark Sheet. Backend đang chạy sẽ đăng khi đến `scheduled_at` (máy bật, đã đăng nhập, có mạng). Đóng Chrome không dừng lịch.

**Chưa có:** `publish_mode=facebook` (Facebook tự đăng sau khi submit lịch).

Hủy bài còn `pending`: **Hủy** trên dashboard hoặc `POST /api/posts/:id/cancel`.
