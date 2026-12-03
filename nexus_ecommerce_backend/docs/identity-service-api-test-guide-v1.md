> **Lưu ý phiên bản:** Hướng dẫn này được giữ để tham chiếu tương thích. Với seed Identity demo v3, phân trang user và các kịch bản Seller/Support mới, hãy ưu tiên `docs/identity-service-api-test-guide-v2.md`.

# Project Nexus — Identity Service API Test Guide (v1)

> Tài liệu dùng để kiểm thử thủ công toàn bộ API Identity Service đã được liệt kê trong API reference. Thực hiện qua Swagger trước; chỉ dùng SQL để chuẩn bị transaction projection giả lập trong database **local/development** nếu chưa có Commerce/Auction Service phát event. Đây không phải hướng dẫn chạy trên production.

## 1. Địa chỉ và quy ước chung

- API base: `http://localhost:3101/api/v1`
- Swagger: `http://localhost:3101/docs`
- Health live: `GET http://localhost:3101/api/v1/health/live`
- Health ready: `GET http://localhost:3101/api/v1/health/ready`
- Envelope thành công: `{ "data": ..., "meta": { "requestId": "..." }, "error": null }`
- Envelope lỗi: `{ "data": null, "meta": { "requestId": "..." }, "error": { "code": "...", "message": "..." } }`

### Cách dùng Swagger Authorize

1. Gọi `POST /api/v1/auth/login` để lấy `data.accessToken`.
2. Trong Swagger, bấm **Authorize**.
3. Dán access token theo đúng định dạng hộp thoại Swagger yêu cầu. Nếu Swagger tự thêm `Bearer`, chỉ dán token thô.
4. Khi đổi người dùng để kiểm tra quyền, authorize lại bằng token của người dùng tương ứng.
5. Không đưa token, mật khẩu thật, `JWT_SECRET` hoặc `DATA_ENCRYPTION_KEY` lên Git hay gửi trong ảnh/log công khai.

### Tài khoản demo (chỉ local/development)

Sau khi chạy `node tools/seed-identity-demo.cjs`, script demo tạo các tài khoản sau:

| Vai trò |            Email            |                    Mật khẩu mặc định                  |
|---------|-----------------------------|-------------------------------------------------------|
|  BUYER  | `demo.buyer01@nexus.local`  | Giá trị `SEED_DEMO_PASSWORD`, mặc định `NexusUser123` |
|  BUYER  | `demo.buyer02@nexus.local`  | Giá trị `SEED_DEMO_PASSWORD`, mặc định `NexusUser123` |
|  SELLER | `demo.seller01@nexus.local` | Giá trị `SEED_DEMO_PASSWORD`, mặc định `NexusUser123` |
|  SELLER | `demo.seller02@nexus.local` | Giá trị `SEED_DEMO_PASSWORD`, mặc định `NexusUser123` |
|  ADMIN  | `admin@nexus.local`         | Giá trị `SEED_ADMIN_PASSWORD` trong `.env` |

ID user demo được sinh bằng UUID v4 ngẫu nhiên tại thời điểm seed. Seed tra cứu tài khoản theo email, vì vậy ID hiện tại ổn định sau khi tài khoản đã được tạo nhưng không có giá trị UUID hard-code dùng chung giữa các database. Hãy lấy ID thật từ `GET /api/v1/admin/users?search=<email>` sau khi đăng nhập Admin hoặc từ API quản lý tương ứng; không sao chép ID từ một máy khác.

Nếu bạn chưa chạy demo seed, các email/ID bên trên không chắc tồn tại. Hãy chạy setup/seed theo README của workspace hoặc dùng ID thật lấy từ API.

## 2. Chuẩn bị môi trường

Từ PowerShell tại thư mục gốc monorepo:

```powershell
npm install

Nếu repository mới clone chưa có .env, copy file mẫu thành .env:
Copy-Item .env.identity.example .env

SETUP FILE .env: >>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>>
Tạo giá trị ngẫu nhiên bằng:
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
Lấy dòng đầu làm JWT_SECRET, dòng thứ hai làm DATA_ENCRYPTION_KEY
SEED_ADMIN_PASSWORD trong file .env là password tài khoản ADMIN mặc định (Đặt tùy ý hoặc giữ nguyên cũng được)
IDENTITY_DATABASE_URL thay "YOUR_PASSWORD" bằng mật khẩu database cài trong máy

npm run identity:setup

node tools/seed-identity-demo.cjs

npm run build:identity

npm run start:identity:dev

TỚI ĐÂY SERVER ĐÃ CHẠY, CTRL+C ĐỂ DỪNG
```

Nếu dự án hiện tại chưa có npm script `identity:setup` hoặc `build:identity`, xem scripts trong `package.json` và sử dụng lệnh có sẵn; không ghi đè `package.json` bằng một file khác. Để chạy test, giữ terminal chạy service mở và dùng terminal/Swagger khác để gọi API.

Kiểm tra `GET /health/live`, `GET /health/ready`, sau đó đăng nhập Admin và demo Buyer/Seller. Nếu muốn kiểm thử reset password end-to-end ở máy local, đặt `ALLOW_DEV_RESET_TOKEN=true` và `NODE_ENV=development` trong `.env`, rồi khởi động lại service. Trong production không trả reset token ra response; cần tích hợp kênh email/notification.

## 3. Danh sách API được bao phủ

Bảng này là danh mục đối chiếu nhanh. Các phần sau hướng dẫn cách gọi, request mẫu, điều kiện dữ liệu và kết quả kỳ vọng cho từng endpoint.

| Method |               Path              | Auth / privilege | Mục đích kiểm thử |
|--------|---------------------------------|---|---|
| POST   | `/auth/register`                | Public | Đăng ký tài khoản |
| POST   | `/auth/login`                   | Public | Đăng nhập, tạo access/refresh token |
| POST   | `/auth/refresh`                 | Refresh token trong body | Xoay refresh token |
| POST   | `/auth/logout`                  | JWT + `AUTH.LOGOUT` | Thu hồi session hiện tại |
| POST   | `/auth/forgot-password`         | Public | Yêu cầu reset password |
| POST   | `/auth/reset-password`          | Reset token trong body | Đặt password mới và thu hồi sessions |
| GET    | `/me`                           | JWT + `PROFILE.VIEW` | Xem profile bản thân |
| PATCH  | `/me`                           | JWT + `PROFILE.UPDATE` | Cập nhật profile |
| PATCH  | `/me/password`                  | JWT + `PROFILE.CHANGE_PASSWORD` | Đổi mật khẩu bản thân |
| GET    | `/admin/users`                  | JWT + `USER.LIST` | Tìm kiếm/lọc/sắp xếp/phân trang users |
| POST   | `/admin/users`                  | JWT + `USER.CREATE` | Admin tạo user |
| GET    | `/admin/users/{id}`             | JWT + `USER.VIEW` | Xem user chưa bị xóa |
| PATCH  | `/admin/users/{id}`             | JWT + `USER.UPDATE` | Cập nhật user/status |
| DELETE | `/admin/users/{id}`             | JWT + `USER.DELETE` | Soft delete và thu hồi sessions |
| PATCH  | `/admin/users/{id}/password`    | JWT + `USER.CHANGE_PASSWORD` | Admin đặt lại password user |
| PUT    | `/admin/users/{id}/roles`       | JWT + `USER.UPDATE` | Thay toàn bộ roles của user |
| GET    | `/admin/roles`                  | JWT + `ROLE.LIST` | Tìm kiếm/sắp xếp roles |
| POST   | `/admin/roles`                  | JWT + `ROLE.CREATE` | Tạo custom role |
| GET    | `/admin/roles/{id}`             | JWT + `ROLE.VIEW` | Xem role và privileges |
| PATCH  | `/admin/roles/{id}`             | JWT + `ROLE.UPDATE` | Thay name/description/privileges |
| DELETE | `/admin/roles/{id}`             | JWT + `ROLE.DELETE` | Xóa role chưa được sử dụng |
| GET    | `/admin/privileges`             | JWT + `ROLE.VIEW` | Xem privilege codes |
| GET    | `/admin/system/configs`         | JWT + `SYSTEM.CONFIG.VIEW` | Xem cấu hình hệ thống |
| PATCH  | `/admin/system/configs/{key}`   | JWT + `SYSTEM.CONFIG.UPDATE` | Cập nhật cấu hình |
| GET    | `/admin/audit-logs`             | JWT + `AUDIT_LOG.VIEW` | Tra cứu audit logs |
| GET    | `/admin/system/health`          | JWT + `SYSTEM.HEALTH.VIEW` | Kiểm tra health có quyền |
| GET    | `/health/live`                  | Public | Liveness |
| GET    | `/health/ready`                 | Public | Readiness/database connection |
| GET    | `/users/{id}/reputation`        | Public | Xem public reputation summary |
| GET    | `/users/{id}/ratings`           | Public | Xem ratings ACTIVE, có phân trang |
| GET    | `/users/{id}/reputation/eligibility?action=AUCTION.BID` | JWT + `REPUTATION.VIEW`; self hoặc ADMIN | Kiểm tra điều kiện/penalty |
| POST   | `/transactions/{transactionType}/{transactionId}/ratings` | JWT + `REPUTATION.RATE` | Tạo rating sau giao dịch đủ điều kiện |
| GET    | `/admin/users/{id}/reputation`  | JWT + `USER.REPUTATION.VIEW` | Xem chi tiết reputation |
| GET    | `/admin/users/{id}/penalties`   | JWT + `REPUTATION.PENALTY.VIEW` | Xem lịch sử penalty |
| POST   | `/admin/users/{id}/penalties`   | JWT + `REPUTATION.PENALTY.APPLY` | Áp dụng penalty/restriction |
| POST   | `/admin/users/{id}/reputation-adjustments` | JWT + `USER.REPUTATION.ADJUST` | Điều chỉnh điểm có audit |
| POST   | `/admin/ratings/{ratingId}/disputes` | JWT + `USER.REPUTATION.ADJUST` | Liên kết vụ việc với rating |
| POST   | `/admin/reputation-disputes/{disputeId}/resolve` | JWT + `USER.REPUTATION.ADJUST` | Giải quyết dispute và cập nhật rating |

### Checklist bao phủ API

Đánh dấu khi hoàn tất kiểm thử:

- [ ] Auth: register, login, refresh, logout, forgot password, reset password.
- [ ] Profile: xem, cập nhật profile, đổi mật khẩu.
- [ ] Admin Users: list/search/filter/sort/page, create, detail, update, soft delete, reset password, replace roles.
- [ ] Roles/Privileges: list roles, create, detail, update, delete, list privileges.
- [ ] System: list/update config, audit logs, admin health.
- [ ] Public/System health: liveness, readiness.
- [ ] Reputation: public summary, public ratings, eligibility, create rating.
- [ ] Admin Reputation: detailed reputation, penalty list/apply, adjustment, associate dispute, resolve dispute.
- [ ] Authorization negative tests: thiếu token, thiếu privilege, user chỉ xem/chỉnh tài nguyên được phép.

## 4. Health APIs

### 4.1 `GET /health/live` — Public

Không cần token.

Kỳ vọng: `200 OK`, body trong `data` có `status: "ok"` và `service: "identity-service"`.

### 4.2 `GET /health/ready` — Public

Không cần token.

Kỳ vọng: `200 OK` khi Identity database kết nối được; response có check database. Tắt PostgreSQL chỉ để test trong môi trường riêng có thể làm readiness trả lỗi.

### 4.3 `GET /admin/system/health` — `SYSTEM.HEALTH.VIEW`

Authorize bằng Admin, gọi endpoint.

Kỳ vọng: `200 OK`, `service: "identity-service"`, `status: "UP"`, `database: "UP"`. Gọi bằng token không có quyền này kỳ vọng `403 Forbidden`.

## 5. Authentication

### 5.1 `POST /auth/register` — Public

Ví dụ body (đổi email, phone và identityNumber mỗi lần chạy lại để tránh unique conflict):

```json
{
  "email": "qa-register-20261014-001@nexus.local",
  "phone": "0918111001",
  "fullName": "QA Register User",
  "identityNumber": "079088811001",
  "gender": "UNSPECIFIED",
  "address": "Ho Chi Minh City, Vietnam",
  "dateOfBirth": "2000-05-20",
  "password": "NexusUser123"
}
```

Kỳ vọng: `201 Created`, `data.user` có ID mới, tài khoản nhận role mặc định theo `DEFAULT_USER_ROLE`. Lưu `data.user.id` làm `REGISTERED_USER_ID`.

Negative tests:
- Gửi lại đúng email/phone/identityNumber: kỳ vọng `409 USER_ALREADY_EXISTS`.
- Mật khẩu không có chữ hoa, chữ thường hoặc chữ số: `400 BAD_REQUEST`.
- Ngày sinh ở tương lai: `400 BAD_REQUEST`.

### 5.2 `POST /auth/login` — Public

Admin:

```json
{
  "username": "admin@nexus.local",
  "password": "<SEED_ADMIN_PASSWORD trong .env>",
  "deviceInfo": "Chrome on Windows - Admin test"
}
```

Demo Buyer/Seller dùng email demo và `SEED_DEMO_PASSWORD` (mặc định `NexusUser123`). Có thể đăng nhập bằng email hoặc phone.

Kỳ vọng: `200 OK`; lưu `data.accessToken` và `data.refreshToken`. Lưu ý token chỉ dành cho test local, không chép token vào tài liệu/commit.

Negative tests:
- Sai mật khẩu hoặc username không tồn tại: `401 AUTH_INVALID_CREDENTIALS`.
- Tài khoản không ACTIVE/đã xóa: không được đăng nhập.

### 5.3 `POST /auth/refresh` — refresh token trong body

Dùng `refreshToken` vừa nhận từ login:

```json
{ "refreshToken": "<refreshToken từ login hiện tại>" }
```

Kỳ vọng: `200 OK`, có cặp token mới. Gọi refresh lần thứ hai với token cũ phải bị từ chối (token rotation, thường `401 REFRESH_TOKEN_INVALID`). Luôn dùng refresh token mới cho lần tiếp theo.

### 5.4 `POST /auth/logout` — Access JWT, `AUTH.LOGOUT`

Authorize bằng một session riêng mà bạn không cần tiếp tục sử dụng. Body có thể là `{}` hoặc truyền refresh token hiện tại để thu hồi cả refresh token:

```json
{ "refreshToken": "<refreshToken của session đang logout>" }
```

Kỳ vọng: `200 OK`. Sau đó gọi `GET /me` bằng access token của session đã logout; kỳ vọng token bị từ chối vì session không còn hoạt động. Không logout session Admin duy nhất đang dùng cho toàn bộ test; hãy login riêng để kiểm tra logout.

### 5.5 `POST /auth/forgot-password` — Public

```json
{ "email": "<email tài khoản test ACTIVE>" }
```

Kỳ vọng: `200 OK` với thông báo chung, không tiết lộ email có tồn tại hay không. Nếu `NODE_ENV=development` và `ALLOW_DEV_RESET_TOKEN=true`, response sẽ có `data.development.resetToken` để test local.

Thử cả email không tồn tại; thông báo chung phải không tiết lộ việc email có được đăng ký.

### 5.6 `POST /auth/reset-password` — Public, one-time reset token

Chỉ có thể hoàn tất test khi lấy được reset token qua response development hoặc kênh gửi email đã tích hợp.

```json
{
  "email": "<email của tài khoản đã yêu cầu reset>",
  "resetToken": "<one-time reset token>",
  "newPassword": "NewNexus123"
}
```

Kỳ vọng: `200 OK`; mật khẩu mới đăng nhập được, mật khẩu cũ không còn dùng được và các session hiện có bị thu hồi. Dùng lại token đã tiêu thụ hoặc token sai/hết hạn kỳ vọng `400 PASSWORD_RESET_TOKEN_INVALID`. Mật khẩu mới phải khác mật khẩu hiện tại.

## 6. Profile API

Dùng token của một user thường để test. Không dùng token Admin cho tất cả các bước, vì như vậy không kiểm tra được RBAC của User.

### 6.1 `GET /me` — `PROFILE.VIEW`

Kỳ vọng: `200 OK`, trả profile của chính user gắn với token, gồm `id`, `fullName`, `email`, `phone`, `identityNumber`, `gender`, `address`, `dateOfBirth`, `status`, `roles`.

### 6.2 `PATCH /me` — `PROFILE.UPDATE`

Body bắt buộc gồm các trường sau:

```json
{
  "fullName": "QA Register User Updated",
  "dateOfBirth": "2000-05-20",
  "gender": "UNSPECIFIED",
  "address": "Nexus QA Address Updated",
  "email": "qa-register-updated-20261014-001@nexus.local"
}
```

Kỳ vọng: `200 OK`, response trả profile mới. Email phải chưa được dùng bởi user khác. Sau đó gọi lại `GET /me` để xác nhận thay đổi.

**Ngày sinh là kiểu DATE**. API nên được kiểm tra/hiển thị dưới dạng ngày `YYYY-MM-DD`; nếu response hiện đang dùng ISO UTC như `2000-05-19T17:00:00.000Z`, giá trị đó tương ứng nửa đêm ngày `2000-05-20` tại Việt Nam (UTC+7). Frontend không nên cắt `YYYY-MM-DD` từ ISO UTC rồi coi đó là ngày sinh địa phương nếu chưa xử lý quy ước timezone.

### 6.3 `PATCH /me/password` — `PROFILE.CHANGE_PASSWORD`

```json
{ "newPassword": "NexusUser456" }
```

Kỳ vọng: `200 OK`; mật khẩu mới đăng nhập được, mật khẩu cũ không còn đăng nhập được. Code hiện tại không nhận `currentPassword` trong DTO. Nếu gửi lại đúng mật khẩu đang dùng, kỳ vọng `400 PASSWORD_UNCHANGED`.

## 7. Admin — Users

Authorize bằng Admin có `USER.LIST`, `USER.CREATE`, `USER.VIEW`, `USER.UPDATE`, `USER.DELETE` và `USER.CHANGE_PASSWORD`.

### 7.1 `GET /admin/users` — search/filter/sort/pagination

API frontend nên gọi qua Gateway: `http://localhost:3000/api/v1/admin/users`. Ví dụ query trong Swagger:

```text
query=demo
status=ACTIVE
gender=MALE
page=1
sortBy=fullName
sortOrder=ASC
```

`search` và `query` đều được hỗ trợ để tìm không phân biệt chữ hoa/thường theo họ tên, email hoặc số điện thoại; `query` là alias của `search`. Nếu cả hai có nội dung, backend ưu tiên `search`; nếu `search` để trống thì dùng `query`, và nếu cả hai rỗng thì lấy danh sách mặc định. `page` bắt đầu từ `1`. `limit` do client quyết định trong khoảng `1–100`, mặc định là `10`; giá trị ngoài phạm vi hoặc không phải số nguyên bị từ chối với HTTP 400. Khi sang trang, frontend phải gửi đúng `page=2`, `page=3`,... và giữ cùng `limit`/bộ lọc để phân trang nhất quán.

Ví dụ gọi:

```text
GET /api/v1/admin/users?page=1&limit=20
GET /api/v1/admin/users?query=buyer&page=1&limit=5
GET /api/v1/admin/users?search=buyer&page=2&limit=20
```

`sortBy` hợp lệ: `fullName`, `email`, `phone`, `createdAt`, `status`. `sortOrder`: `ASC` hoặc `DESC`. Kết quả có `data.items`, `data.pagination` (trong đó `limit` phản ánh giá trị client yêu cầu sau validation) và `data.empty`. Nếu `page` lớn hơn `totalPages`, `items` rỗng. Mặc định danh sách loại trừ user soft-deleted; có thể thử `status=DELETED` riêng để kiểm tra lọc user đã xóa mềm.

### 7.2 `POST /admin/users` — `USER.CREATE`

```json
{
  "email": "qa-admin-created-20261014-001@nexus.local",
  "phone": "0918111002",
  "fullName": "QA Admin Created",
  "identityNumber": "079088811002",
  "gender": "MALE",
  "address": "Nexus QA Address",
  "dateOfBirth": "2000-05-20",
  "password": "NexusUser123"
}
```

Kỳ vọng: `201 Created`. Lưu `data.id` làm `ADMIN_CREATED_USER_ID`; dùng ID này cho các bài test admin detail/update/password/roles/delete. Khi chạy lại, thay email, phone, identity number.

Negative test: gửi email hoặc phone hoặc identity number đã dùng thì kỳ vọng `409 USER_ALREADY_EXISTS`.

### 7.3 `GET /admin/users/{id}` — `USER.VIEW`

Dùng `ADMIN_CREATED_USER_ID` hoặc demo user ID.

Kỳ vọng: `200 OK` với chi tiết user. ID không tồn tại hoặc đã xóa mềm kỳ vọng `404 USER_NOT_FOUND`.

### 7.4 `PATCH /admin/users/{id}` — `USER.UPDATE`

```json
{
  "fullName": "QA Admin Created Updated",
  "dateOfBirth": "2001-06-06",
  "gender": "MALE",
  "address": "Nexus QA Address Updated",
  "email": "qa-admin-created-updated-20261014-001@nexus.local",
  "status": "ACTIVE"
}
```

`status` là optional và chỉ nhận `ACTIVE`, `INACTIVE`, `SUSPENDED`; không gửi `DELETED` trong API này. Kỳ vọng `200 OK`, `updatedAt` thay đổi. Sau `PATCH`, gọi `GET /admin/users/{id}` để xác nhận dữ liệu đã lưu.

Negative tests: email trùng kỳ vọng `409 EMAIL_ALREADY_EXISTS`; status không hợp lệ kỳ vọng `400`.

### 7.5 `PATCH /admin/users/{id}/password` — `USER.CHANGE_PASSWORD`

```json
{ "newPassword": "AdminReset456" }
```

Kỳ vọng `200 OK`; user phải đăng nhập lại bằng mật khẩu mới. Các session đang mở của user bị thu hồi.

### 7.6 `PUT /admin/users/{id}/roles` — `USER.UPDATE`

Body là **mảng role ID**, không phải role codes:

```json
{
  "roleIds": ["<UUID của role USER/BUYER/SELLER lấy từ GET /admin/roles>"]
}
```

API thay thế toàn bộ role assignment hiện có. Kỳ vọng `200 OK` và `data.roles` phản ánh danh sách role mới. Với user dùng riêng để test, thử tiếp `{"roleIds": []}` để xác nhận xóa toàn bộ role assignment được chấp nhận. Không dùng Admin hoặc tài khoản dùng cho các bài test còn lại làm đối tượng thử.

Negative test: UUID role không tồn tại hoặc role đã xóa kỳ vọng `400 ROLE_ID_INVALID`.

### 7.7 `DELETE /admin/users/{id}` — `USER.DELETE`

Chỉ thực hiện sau khi các test trên với `ADMIN_CREATED_USER_ID` đã hoàn tất. Với `USER_SOFT_DELETE=true`, kỳ vọng response cho biết `deleted: true`, `softDelete: true`; các session của user bị thu hồi.

Sau đó kiểm tra:
- `GET /admin/users/{id}`: kỳ vọng `404 USER_NOT_FOUND`.
- `GET /admin/users` không filter: user không nằm trong danh sách thông thường.
- Gửi DELETE lần thứ hai: kỳ vọng báo user không tồn tại/đã xóa, không xóa tiếp.

Không xóa tài khoản Admin hoặc tài khoản demo đang dùng để test.

## 8. Admin — Roles và Privileges

### 8.1 `GET /admin/roles` — `ROLE.LIST`

Trong Swagger, truyền đầy đủ query để tránh báo thiếu trường:

```text
search=USER
sortBy=name
sortOrder=ASC
```

`sortBy` theo code hiện tại: `name`, `code`, `createdAt`; `sortOrder`: `ASC` hoặc `DESC`. Kỳ vọng `200 OK`, `data.items` chứa role và `privileges`.

### 8.2 `GET /admin/privileges` — `ROLE.VIEW`

Kỳ vọng `200 OK`, trả danh sách các privilege codes được seed. Kiểm tra có các quyền cần test như `USER.LIST`, `USER.CREATE`, `REPUTATION.RATE`, `USER.REPUTATION.ADJUST`.

### 8.3 `POST /admin/roles` — `ROLE.CREATE`

Tạo role test riêng. Thay suffix mỗi lần chạy lại:

```json
{
  "name": "QA Content Moderator",
  "code": "QA_CONTENT_MOD_20261014",
  "description": "Temporary role used for API testing.",
  "privileges": ["PRODUCT.VIEW", "PRODUCT.LIST"]
}
```

Kỳ vọng `201 Created`. Lưu `data.id` là `TEST_ROLE_ID`. `code` phải duy nhất, viết hoa và chỉ gồm chữ/số/underscore. Nếu bỏ trường `privileges`, code dùng cấu hình role mặc định `READ_ONLY`.

### 8.4 `GET /admin/roles/{id}` — `ROLE.VIEW`

Dùng `TEST_ROLE_ID`. Kỳ vọng `200 OK`, response gồm tên, mã, mô tả và danh sách privilege codes.

### 8.5 `PATCH /admin/roles/{id}` — `ROLE.UPDATE`

```json
{
  "name": "QA Content Moderator Updated",
  "description": "Updated role for API test.",
  "privileges": ["PRODUCT.VIEW", "PRODUCT.LIST", "PRODUCT.SEARCH"]
}
```

Kỳ vọng `200 OK`. API thay thế toàn bộ privilege set của role bằng danh sách mới; các quyền cũ không có trong mảng sẽ bị gỡ.

### 8.6 `DELETE /admin/roles/{id}` — `ROLE.DELETE`

Xóa `TEST_ROLE_ID` sau khi chắc chắn role không còn gán cho user nào. Kỳ vọng `{ "deleted": true }`. Negative tests:
- Xóa role hệ thống: `409 SYSTEM_ROLE_PROTECTED`.
- Xóa role vẫn đang gán cho user: `409 ROLE_IN_USE`.
- Xóa role không tồn tại/đã xóa: `404 ROLE_NOT_FOUND`.

Để kiểm thử `ROLE_IN_USE`, chỉ gán `TEST_ROLE_ID` cho tài khoản test riêng qua `PUT /admin/users/{id}/roles`, sau đó gỡ role khỏi user trước khi DELETE.

## 9. Admin — System config, audit, health

### 9.1 `GET /admin/system/configs` — `SYSTEM.CONFIG.VIEW`

Không query: lấy toàn bộ configs. Có thể thêm query `search=AUCTION` hoặc `search=SESSION`.

Kỳ vọng `200 OK`, `data.items` có các trường `config_key`, `config_value`, `description`; tổng số mặc định của bộ seed hiện tại là 57 keys.

### 9.2 `PATCH /admin/system/configs/{key}` — `SYSTEM.CONFIG.UPDATE`

Ví dụ thay đổi `SESSION_TIMEOUT_MINUTES`:

```http
PATCH /api/v1/admin/system/configs/SESSION_TIMEOUT_MINUTES
```

Body:

```json
{ "configValue": 31 }
```

Kỳ vọng `200 OK`. Sau đó GET config để xác minh. **Đọc và ghi lại giá trị cũ trước khi PATCH, rồi khôi phục giá trị cũ sau test** để không làm ảnh hưởng các bài auth tiếp theo. Giá trị JSON phải giữ đúng kiểu dữ liệu của config. Thử key không tồn tại: `404 SYSTEM_CONFIG_NOT_FOUND`; thử sai kiểu dữ liệu: `400 SYSTEM_CONFIG_TYPE_MISMATCH`.

### 9.3 `GET /admin/audit-logs` — `AUDIT_LOG.VIEW`

Ví dụ query:

```text
action=User
entityType=USER
page=1
limit=20
```

Các query đều tùy chọn. Kỳ vọng `200 OK`, danh sách mới nhất trước, có `items`, `pagination`, `empty`. Sau khi tạo/cập nhật/xóa user hoặc role, chạy lại để tìm event audit liên quan. Audit là append-only; không có API sửa/xóa audit log trong danh sách API này.

## 10. Reputation API

### 10.1 `GET /users/{id}/reputation` — Public

Ví dụ: `GET /api/v1/users/<USER_ID>/reputation`.

Không cần token. Kỳ vọng `200 OK` với reputation summary/trust level của demo Buyer. ID phải tồn tại.

### 10.2 `GET /users/{id}/ratings` — Public

Ví dụ:

```text
GET /api/v1/users/<USER_ID>/ratings?page=1&limit=10
```

Kỳ vọng `200 OK` với `items`, `pagination`, `averageScore`, `empty`. API public list chỉ hiển thị ratings có status `ACTIVE`; `items: []`, `total: 0`, `averageScore: null` hợp lệ nếu user chưa có rating ACTIVE.

### 10.3 `GET /users/{id}/reputation/eligibility?action=AUCTION.BID` — `REPUTATION.VIEW`; self hoặc ADMIN

Dùng token `demo.buyer01` và chính User ID `<USER_ID>`, hoặc dùng Admin để kiểm tra user khác.

Query `action` ví dụ:
- `AUCTION.BID`
- `AUCTION.CREATE`

Kỳ vọng `200 OK` trả `eligible`, `score`, `trustLevel`, `enforcementEnabled` và có thể `reason`. Demo `buyer02` có penalty fixture hạn chế `AUCTION.BID`; có thể dùng ID `<USER_ID>` để kiểm thử nhánh bị từ chối. Gọi bằng user thường cho ID người khác: kỳ vọng `403 REPUTATION_ELIGIBILITY_FORBIDDEN`.

### 10.4 Chuẩn bị giao dịch test cho `POST /transactions/{transactionType}/{transactionId}/ratings`

Rating yêu cầu một dòng giao dịch hợp lệ trong `reputation_transactions`. Trong hệ thống tích hợp thật, giao dịch đó phải đến từ Commerce/Auction qua API/event; Identity không truy cập trực tiếp database của service khác.

Nếu hiện chỉ chạy Identity Service, trước tiên đã chạy demo seed và chỉ thực hiện câu SQL sau ở database local/development. Dùng transaction ID mới mỗi lần test; ví dụ suffix `20261014-001`:

```sql
INSERT INTO public.reputation_transactions (
  transaction_type, transaction_id, buyer_user_id, seller_user_id,
  outcome, completed_at, source_event_id
)
VALUES (
  'ORDER',
  'SEED-ORDER-TEST-20261014-001',
  '<USER_ID>',
  '<USER_ID>',
  'COMPLETED',
  NOW(),
  'API-TEST-EVENT-20261014-001'
)
ON CONFLICT (transaction_type, transaction_id) DO NOTHING;
```

Đây chỉ là transaction projection giả lập, không phải đơn hàng thật. Buyer và Seller phải là hai user khác nhau và cả hai User ID phải tồn tại.

### 10.5 `POST /transactions/{transactionType}/{transactionId}/ratings` — `REPUTATION.RATE`

Authorize bằng token `demo.buyer01@nexus.local` (quyền `REPUTATION.RATE`) rồi gọi:

```http
POST /api/v1/transactions/ORDER/SEED-ORDER-TEST-20261014-001/ratings
```

Body:

```json
{
  "score": 5,
  "comment": "Test rating for local development."
}
```

Kỳ vọng `201 Created`; response có `data.rating.id` và `data.reputation`. **`ratingId` là `data.rating.id` trả về ở đây**, không phải transaction ID hoặc `source_event_id`.

Negative tests:
- `transactionType` khác `ORDER`/`AUCTION`: `400 TRANSACTION_TYPE_INVALID`.
- Transaction không có hoặc outcome chưa `COMPLETED`/`SETTLED`/`SUCCESS`: `409 TRANSACTION_NOT_ELIGIBLE_FOR_RATING`.
- User gọi không phải Buyer/Seller của transaction: `400 NOT_A_TRANSACTION_PARTICIPANT`.
- Cùng người đánh giá gửi lần thứ hai cho cùng transaction: `409 TRANSACTION_ALREADY_RATED`.
- `score` ngoài 1–5 hoặc comment quá 2.000 ký tự: `400` validation.

### 10.6 `GET /admin/users/{id}/reputation` — `USER.REPUTATION.VIEW`

Dùng User ID demo. Kỳ vọng `200 OK`, chứa summary chi tiết, ratings, penalties và adjustments.

### 10.7 `GET /admin/users/{id}/penalties` — `REPUTATION.PENALTY.VIEW`

Ví dụ dùng demo Buyer Two ID `<USER_ID>`, có sẵn penalty demo. Kỳ vọng `200 OK`, response có `items` và `empty`.

### 10.8 `POST /admin/users/{id}/penalties` — `REPUTATION.PENALTY.APPLY`

Chạy bằng Admin và dùng User ID demo hoặc tài khoản test:

```json
{
  "penaltyType": "QA_API_TEST_RESTRICTION",
  "reason": "Temporary development test of reputation restriction.",
  "scoreDelta": -5,
  "restrictedActions": ["AUCTION.BID"],
  "restrictionUntil": "2026-10-20T00:00:00.000Z"
}
```

Kỳ vọng `201 Created`, trả penalty và reputation summary mới. Sau đó gọi eligibility với `action=AUCTION.BID` để xác minh nếu restriction vẫn còn hiệu lực, hệ thống trả `eligible: false` và `reason: ACTIVE_REPUTATION_PENALTY`. Dùng ngày tương lai phù hợp thời điểm bạn test; đừng áp dụng penalty trên production.

### 10.9 `POST /admin/users/{id}/reputation-adjustments` — `USER.REPUTATION.ADJUST`

```json
{
  "delta": 5,
  "reason": "QA adjustment test with audit trail."
}
```

Kỳ vọng `201 Created`, trả adjustment mới và reputation summary. `delta` trong khoảng -100 đến 100; reason dài 5–2.000 ký tự.

### 10.10 `POST /admin/ratings/{ratingId}/disputes` — `USER.REPUTATION.ADJUST`

`ratingId` phải là ID của một hàng trong `user_ratings`. Không dùng `transactionId`, `source_event_id`, User ID hay external case ID thay thế.

Body:

```json
{ "externalDisputeId": "SUPPORT-CASE-LOCAL-20261014-001" }
```

Để lấy `ratingId`, dùng `data.rating.id` từ bước tạo rating, hoặc ID rating seed chưa gắn tranh chấp (chỉ khi seed đó tồn tại). Kỳ vọng `201 Created` và response có UUID `id` của bản ghi dispute. Lưu UUID này làm `DISPUTE_ID`; `externalDisputeId` chỉ là mã tham chiếu bên ngoài.

### 10.11 `POST /admin/reputation-disputes/{disputeId}/resolve` — `USER.REPUTATION.ADJUST`

Dùng UUID dispute nội bộ `DISPUTE_ID` nhận từ API associate dispute, không dùng external case code.

Kết quả `UPHELD`:

```json
{
  "outcome": "UPHELD",
  "resolutionNote": "Evidence reviewed; original rating upheld."
}
```

Kết quả `REMOVED`:

```json
{
  "outcome": "REMOVED",
  "resolutionNote": "Evidence reviewed; rating removed from reputation calculation."
}
```

Kết quả `ADJUSTED`:

```json
{
  "outcome": "ADJUSTED",
  "resolutionNote": "Evidence reviewed; score adjusted.",
  "adjustedScore": 4
}
```

Mỗi dispute chỉ được resolve một lần; outcome phải là `UPHELD`, `REMOVED`, `ADJUSTED`. Với `ADJUSTED`, `adjustedScore` bắt buộc từ 1 đến 5. Kỳ vọng `201 Created` trong API controller hiện tại. Sau resolve, dùng public ratings/admin reputation để kiểm tra status/score đã thay đổi theo kết quả.

## 11. Thứ tự test khuyến nghị (để không phá dữ liệu giữa chừng)

1. Health live/ready.
2. Login Admin và lưu Admin token; login demo Buyer/Seller và lưu token riêng.
3. GET roles, privileges, system configs; ghi lại role IDs và giá trị config ban đầu.
4. Register một user mới; test GET/PATCH `/me`, sau đó test đổi mật khẩu.
5. Test forgot/reset trên một user riêng; bật dev reset token nếu chưa có email provider.
6. Test Admin Users: list, create tài khoản tạm, detail, patch, admin change password, replace roles.
7. Test role CRUD; khôi phục role assignment ban đầu (hoặc unassign role test) trước khi xóa custom role.
8. Test config PATCH rồi restore giá trị cũ; test audit logs và admin health.
9. Test public reputation, ratings, eligibility.
10. Chuẩn bị transaction fixture riêng, test tạo Rating, sau đó associate dispute rồi resolve.
11. Test delete tài khoản tạm cuối cùng; xác minh GET detail không còn trả user.
12. Test logout bằng session riêng; kiểm tra access token của session đã logout bị từ chối.

## 12. Kiểm thử phân quyền chung

Lặp lại ít nhất các trường hợp này với token thích hợp:

- Không có token gọi `/me`, `/admin/users`, `/admin/roles`: kỳ vọng `401 Unauthorized`.
- Token Buyer gọi API chỉ Admin như `POST /admin/users` hoặc `PATCH /admin/system/configs/SESSION_TIMEOUT_MINUTES`: kỳ vọng `403 Forbidden`.
- User thường gọi eligibility cho ID của người khác: `403 REPUTATION_ELIGIBILITY_FORBIDDEN`.
- Admin gọi API có đủ privilege: thành công theo validation và dữ liệu đầu vào.
- User có quyền `REPUTATION.RATE` nhưng không phải participant của transaction: `400 NOT_A_TRANSACTION_PARTICIPANT`.

## 13. Lưu ý để kết quả test đáng tin cậy

- Tất cả email, phone, identity number phải unique; thay suffix khi lặp lại test register/create user.
- Không dùng một transaction đã được chính người đánh giá đánh giá để kiểm thử thành công lần nữa; unique constraint sẽ chặn.
- Không đoán `ratingId` hoặc `disputeId`: lấy từ response API hoặc truy vấn ID của đúng bảng trên database local.
- Khi test `PUT /admin/users/{id}/roles`, body dùng `roleIds` là UUID array, và PUT thay thế toàn bộ role assignments.
- Khi test soft delete, không xóa Admin hoặc tài khoản demo dùng để đăng nhập.
- `USER_SOFT_DELETE=true` theo cấu hình; SRS yêu cầu xem chi tiết chỉ cho tài khoản chưa bị xóa và không quy định API restore.
- Reset password, logout, role changes và config changes có tác động đến trạng thái người dùng/session; thực hiện gần cuối và ghi lại giá trị trước khi sửa.
- Với API bị lỗi `500`, hãy lấy stack trace ở terminal và `requestId`; response `INTERNAL_SERVER_ERROR` một mình chưa đủ để xác định nguyên nhân.

## 14. Bảng trạng thái hoàn tất

| Nhóm | Điều kiện xem là đạt |
|---|---|
| Authentication | Login/refresh rotation/logout/forgot-reset chạy như mong đợi; token bị thu hồi không dùng lại được. |
| Profile | GET trả đúng user hiện tại; PATCH lưu trường mới; đổi mật khẩu có hiệu lực. |
| Users | CRUD, lọc và phân trang hoạt động; email trùng bị chặn; soft-deleted user không xem được bằng detail endpoint. |
| Roles/Privileges | Có thể xem privilege; tạo/đọc/sửa/xóa custom role; system role hoặc role đang dùng bị bảo vệ. |
| System | Đọc config, cập nhật cùng kiểu dữ liệu, khôi phục config sau test; audit và health chạy. |
| Reputation | Summary/ratings/eligibility trả dữ liệu; chỉ participant của transaction hợp lệ tạo rating; dispute gắn đúng rating và resolve đúng outcome. |
| Security | API được bảo vệ trả 401 khi thiếu token, 403 khi thiếu privilege hoặc không đúng phạm vi dữ liệu. |

**Nguồn nghiệp vụ:** SRS Project Nexus v1.0 là nguồn yêu cầu cho quy tắc phân quyền, soft delete, rating sau giao dịch hoàn tất, điều kiện reputation và auditing. Nếu response thực tế khác kỳ vọng trong hướng dẫn này, ghi lại requestId, status code, response body đã che dữ liệu nhạy cảm, rồi đối chiếu code hiện tại và SRS trước khi sửa.

> Lưu ý seed v3: 12 demo users được tạo với UUID v4 ngẫu nhiên; ID tồn tại được giữ nguyên khi seed lại theo email, cộng Admin; các fixture được dùng để test pagination page 1/page 2 với limit=10. Xem `docs/IDENTITY-DEMO-SEED-V2.md` để có danh sách đầy đủ và kịch bản hiện hành.
