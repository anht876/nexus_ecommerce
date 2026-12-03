# Project Nexus — Identity Service API Test Guide (v2)

> Tài liệu kiểm thử thủ công Identity Service theo source baseline cập nhật ngày 28/10/2026. Ngoài API gốc (Auth, Profile, Users, RBAC, System, Reputation), phiên bản này bổ sung session management, address book, reputation history/badges/eligibility summary và workflow một tài khoản Buyer/Seller (seller upgrade request + active mode). Dùng Swagger trước; chỉ dùng SQL fixture cho transaction projection trong database **local/development** khi Commerce/Auction chưa phát event. Không áp dụng hướng dẫn reset dữ liệu hoặc fixture trên production. Một số thay đổi là bản candidate cần xác nhận bằng build/smoke test trên repository thật trước khi khẳng định runtime đã đạt.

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

### Tài khoản sau khi dựng database mới (local/development)

Với source baseline cập nhật, tài khoản được đảm bảo tạo bởi `tools/seed-identity.cjs` là:

| Vai trò | Email | Mật khẩu |
|---|---|---|
| ADMIN | `admin@nexus.local` | Giá trị `SEED_ADMIN_PASSWORD` trong file `.env` tại thời điểm seed |

`tools/seed-identity.cjs` tạo dữ liệu nền tảng (roles, privileges, system configs và Admin). Dữ liệu demo là bước riêng, chạy có chủ đích bằng `npm run identity:seed:demo` sau `npm run identity:setup`. Seed demo v3 sinh UUID v4 ngẫu nhiên khi tạo user mới; khi chạy lại, user hiện hữu được giữ ID bằng khóa nghiệp vụ normalized email, cộng Admin nền tảng; dataset này đủ kiểm tra trang 1 và trang 2 khi `limit=10`. Các trường hợp role Buyer/Seller/Support Staff, tài khoản bị suspend, seller-upgrade request, address book, session history, reset-token vô hiệu, login attempts và reputation đều có fixture đại diện.

Dùng các email/ID trong phần **Tài khoản demo** của `docs/IDENTITY-DEMO-SEED-V2.md`, không tự dựng ID thủ công. Tất cả demo accounts sử dụng `SEED_DEMO_PASSWORD` trong `.env` (nếu biến bị bỏ trống thì script còn fallback local `NexusUser123`); seed không in mật khẩu ra terminal. Không chạy lệnh seed demo ở production.

## 2. Chuẩn bị môi trường và dựng lại database bằng tay

Phần này áp dụng cho **máy local/development**. Bạn nói sẽ xóa database bằng tay nên hướng dẫn này không yêu cầu dùng script reset database. Không xóa database production/staging; thao tác drop không thể hoàn tác nếu không có backup.

### 2.1 Dừng các ứng dụng trước

1. Dừng Identity Service bằng `Ctrl+C` trong terminal đang chạy `npm run start:identity:dev`.
2. Dừng API Gateway và các service khác nếu chúng đang kết nối vào Identity DB.
3. Đóng các Query Tool hoặc tab pgAdmin đang sử dụng `nexus_manual_identity`.
4. Đảm bảo `.env` ở root monorepo trỏ đúng database local `nexus_manual_identity`.

### 2.2 Xóa database trong pgAdmin

1. Mở pgAdmin và kết nối vào PostgreSQL server local.
2. Trong Browser bên trái, mở `Servers` → server PostgreSQL của bạn → `Databases`.
3. Xác nhận tên database mục tiêu chính xác là **`nexus_manual_identity`**. Không chọn `postgres`, `template0`, `template1` hoặc database của service khác.
4. Nhấp chuột phải `nexus_manual_identity` → **Delete/Drop** → xác nhận.
5. Refresh `Databases` để xác nhận database đã biến mất.

Nếu pgAdmin báo database đang được sử dụng, không cố drop lặp lại khi NestJS vẫn chạy. Kết nối Query Tool vào database mặc định `postgres` (không phải database mục tiêu) và chạy lệnh sau trong **local development** để ngắt các session đang kết nối đến DB mục tiêu:

```sql
SELECT pg_terminate_backend(pid)
FROM pg_stat_activity
WHERE datname = 'nexus_manual_identity'
  AND pid <> pg_backend_pid();
```

Sau đó thực hiện lại thao tác Delete/Drop trên `nexus_manual_identity`.

**Tùy chọn tạo database thủ công:** nếu bạn không muốn `identity:setup` tự tạo DB, trong pgAdmin nhấp phải `Databases` → `Create` → `Database...`, nhập tên `nexus_manual_identity`, chọn đúng owner (thường là `postgres` trong máy local) → Save. Nếu `identity:setup` của repo đã có khả năng tạo DB, bạn có thể bỏ qua bước tạo database và để setup tạo lại.

### 2.3 Kiểm tra `.env` và secret

Từ PowerShell tại thư mục gốc monorepo (nơi có `package.json`):

```powershell
npm install
```

Nếu repository chưa có `.env`, tạo từ mẫu được giữ trong workspace. Nếu gói của bạn có `.env.identity.example`, có thể copy bằng:

```powershell
Copy-Item .env.identity.example .env
```

Nếu `.env` đã tồn tại, **không chép đè**; chỉ kiểm tra các biến cần thiết. Các biến chính:

- `IDENTITY_DATABASE_URL`: phải trỏ tới `localhost` (hoặc PostgreSQL local bạn chủ động cấu hình) và database `nexus_manual_identity`.
- `JWT_SECRET`: secret ngẫu nhiên, không commit lên Git.
- `DATA_ENCRYPTION_KEY`: khóa base64 giải mã dữ liệu định danh. Khi đã có dữ liệu, không thay khóa tùy tiện; với database vừa drop, cần đặt khóa rồi giữ ổn định.
- `SEED_ADMIN_PASSWORD`: mật khẩu được dùng khi seed admin vào database trống.
- `NODE_ENV=development` và `ALLOW_DEV_RESET_TOKEN=true` chỉ dùng nếu cần test forgot/reset password qua reset token trả trong response local. Tắt những cờ này ngoài môi trường development.

Có thể tạo secret ngẫu nhiên (chạy riêng từng lệnh và chép output vào `.env`):

```powershell
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```
Dùng output thứ nhất cho `JWT_SECRET`, output thứ hai cho `DATA_ENCRYPTION_KEY`. Không gửi hoặc commit `.env`, database password, token hoặc key.

### 2.4 Tạo schema và seed sau khi đã drop DB bằng tay

Tại root monorepo chạy:

```powershell
npm run identity:setup
npm run build:identity
```

`identity:setup` là bước dựng schema/seed hiện có của repository (khác với script reset DB). Nó phải áp `database/identity-schema.sql`, seed roles/privileges/system configs/admin và chạy verify nếu script được cấu hình như README của workspace. Nếu setup báo thiếu npm script, mở `package.json` kiểm tra scripts hiện có; không chép đè toàn bộ `package.json` bằng một snippet.

TẠO DỮ LIỆU DEMO (chỉ local/development; đã thay placeholder SEED_DEMO_PASSWORD):
```powershell
npm run identity:seed:demo
npm run identity:verify
```

### 2.5 Khởi động và health check

Terminal 1:

```powershell
npm run start:identity:dev
```

Giữ terminal này chạy. Terminal 2:

```powershell
npm run identity:verify
npm run identity:smoke
```

Chỉ dùng lệnh trên nếu chúng tồn tại trong `package.json` hiện tại. Nếu chưa có, kiểm tra README của workspace và `package.json`; không tự giả định script đã được cài đặt.

Mở Swagger tại `http://localhost:3101/docs`, rồi kiểm tra:

- `GET http://localhost:3101/api/v1/health/live`
- `GET http://localhost:3101/api/v1/health/ready`

Kỳ vọng `200 OK` khi process sống và Identity DB sẵn sàng. Không coi build thành công là bằng chứng rằng toàn bộ API đã chạy đúng; vẫn phải chạy smoke và các test ở phần dưới.

## 3. Danh sách API được bao phủ (API Identity baseline + frontend gap)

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
| GET    | `/me/sessions`                  | JWT | Liệt kê các session thuộc chính user; không lộ token/hash |
| DELETE | `/me/sessions/{sessionId}`      | JWT | Thu hồi một session thuộc chính user |
| GET    | `/me/addresses`                 | JWT | Liệt kê address book của bản thân |
| POST   | `/me/addresses`                 | JWT | Tạo địa chỉ giao hàng |
| PATCH  | `/me/addresses/{addressId}`     | JWT | Cập nhật địa chỉ thuộc bản thân |
| DELETE | `/me/addresses/{addressId}`     | JWT | Soft-delete địa chỉ thuộc bản thân |
| GET    | `/me/active-mode`               | JWT | Xem mode hiện tại và các mode khả dụng theo role |
| PATCH  | `/me/active-mode`               | JWT | Đổi mode BUYER/SELLER cho session hiện tại |
| POST   | `/me/seller-upgrade-requests`   | JWT + `SELLER_APPLICATION.SUBMIT` | Gửi yêu cầu nâng cấp Seller |
| GET    | `/me/seller-upgrade-requests`   | JWT + `SELLER_APPLICATION.VIEW_OWN` | Xem lịch sử yêu cầu của bản thân |
| POST   | `/me/seller-upgrade-requests/{requestId}/cancel` | JWT + `SELLER_APPLICATION.VIEW_OWN` | Hủy yêu cầu đang PENDING của mình |
| GET    | `/admin/seller-upgrade-requests` | JWT + `SELLER_APPLICATION.REVIEW` | Admin/Support xem hàng đợi duyệt |
| GET    | `/admin/seller-upgrade-requests/{requestId}` | JWT + `SELLER_APPLICATION.REVIEW` | Xem chi tiết yêu cầu |
| POST   | `/admin/seller-upgrade-requests/{requestId}/approve` | JWT + `SELLER_APPLICATION.REVIEW` | Duyệt và thêm SELLER, giữ BUYER |
| POST   | `/admin/seller-upgrade-requests/{requestId}/reject` | JWT + `SELLER_APPLICATION.REVIEW` | Từ chối và ghi lý do |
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
| GET    | `/users/{id}/reputation/history?page=1&limit=20` | Public | Lịch sử snapshot score/trust, newest first |
| GET    | `/users/{id}/reputation/badges` | Public | Placeholder minh bạch khi chính sách badge chưa cấu hình |
| GET    | `/users/{id}/reputation/privileges` | JWT + `REPUTATION.VIEW`; self hoặc ADMIN | Tổng hợp eligibility bid/create auction và ngưỡng hiện tại |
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
- [ ] Sessions: liệt kê session, thu hồi session của chính mình, kiểm tra token của session đã revoke bị từ chối.
- [ ] Address book: tạo/list/update/soft-delete địa chỉ, kiểm tra ownership và default address.
- [ ] Buyer/Seller: đăng ký mặc định BUYER, submit/list/cancel seller-upgrade request, Admin/Support review, approve/reject và đổi active mode theo role.
- [ ] Reputation additions: history phân trang, badges `configured=false` khi chưa có policy, privileges/eligibility tổng hợp.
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
  "email": "qa-register-20261017-001@nexus.local",
  "phone": "0918111001",
  "fullName": "QA Register User",
  "identityNumber": "079088811001",
  "gender": "UNSPECIFIED",
  "address": "Ho Chi Minh City, Vietnam",
  "dateOfBirth": "2000-05-20",
  "password": "NexusUser123"
}
```

Kỳ vọng theo source cập nhật: `201 Created`, `data.user` có ID mới và role `BUYER` mặc định. Lưu `data.user.id` làm `REGISTERED_USER_ID`. Cấu hình hệ thống `DEFAULT_USER_ROLE` trong bảng `system_configs` cần được seed là `BUYER` cho cấu hình này.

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

Sau fresh setup, đăng nhập Admin bằng `admin@nexus.local` và `SEED_ADMIN_PASSWORD`. Buyer test tạo qua `/auth/register`; không giả định có sẵn email hoặc UUID demo. Tài khoản Buyer có thể đăng nhập bằng email hoặc phone.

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

Kỳ vọng: `200 OK` với thông báo chung, không tiết lộ email có tồn tại hay không. Identity hiện ghi encrypted outbox intent nhưng chưa publish shared PasswordResetRequested event sang Notification; vì vậy chưa có email reset thật. Nếu `NODE_ENV=development` và `ALLOW_DEV_RESET_TOKEN=true`, response có thể bao gồm `data.development.resetToken` để test local. Không bật chế độ này ngoài development.

Thử cả email không tồn tại; thông báo chung phải không tiết lộ việc email có được đăng ký.

### 5.6 `POST /auth/reset-password` — Public, one-time reset token

Chỉ có thể hoàn tất test khi lấy được reset token qua response development. SendGrid adapter đã có trong Notification nhưng luồng reset từ Identity chưa được tích hợp.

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
  "email": "qa-register-updated-20261017-001@nexus.local"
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
query=buyer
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
  "email": "qa-admin-created-20261017-001@nexus.local",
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

Dùng `ADMIN_CREATED_USER_ID` hoặc `REGISTERED_USER_ID` đã lưu từ response đăng ký.

Kỳ vọng: `200 OK` với chi tiết user. ID không tồn tại hoặc đã xóa mềm kỳ vọng `404 USER_NOT_FOUND`.

### 7.4 `PATCH /admin/users/{id}` — `USER.UPDATE`

```json
{
  "fullName": "QA Admin Created Updated",
  "dateOfBirth": "2001-06-06",
  "gender": "MALE",
  "address": "Nexus QA Address Updated",
  "email": "qa-admin-created-updated-20261017-001@nexus.local",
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

Không xóa tài khoản Admin hoặc tài khoản test đang dùng để chạy các bài test còn lại.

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

Kỳ vọng `200 OK`, `data.items` có các trường `config_key`, `config_value`, `description`; tổng số cấu hình chuẩn được seed là 57 keys.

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

Ví dụ: `GET /api/v1/users/{REGISTERED_USER_ID}/reputation`. Không cần token. Kỳ vọng `200 OK` với reputation summary/trust level. Thay `{REGISTERED_USER_ID}` bằng UUID thật từ `POST /auth/register`; nếu ID không tồn tại, không dùng UUID mẫu.

### 10.2 `GET /users/{id}/ratings` — Public

Ví dụ:

```text
GET /api/v1/users/{SELLER_USER_ID}/ratings?page=1&limit=10
```

Kỳ vọng `200 OK` với `items`, `pagination`, `averageScore`, `empty`. API public list chỉ hiển thị ratings có status `ACTIVE`; `items: []`, `total: 0`, `averageScore: null` hợp lệ nếu user chưa có rating ACTIVE.

### 10.3 `GET /users/{id}/reputation/eligibility?action=AUCTION.BID` — `REPUTATION.VIEW`; self hoặc ADMIN

Dùng token của một user test và chính ID của user đó, hoặc dùng Admin để kiểm tra user khác.

Query `action` ví dụ:
- `AUCTION.BID`
- `AUCTION.CREATE`

Kỳ vọng `200 OK` trả `eligible`, `score`, `trustLevel`, `enforcementEnabled` và có thể `reason`. Để kiểm thử nhánh bị từ chối do penalty, Admin cần áp dụng penalty vào một user test riêng bằng API trong mục 10.8. Gọi bằng user thường cho ID người khác: kỳ vọng `403 REPUTATION_ELIGIBILITY_FORBIDDEN`.

### 10.4 Chuẩn bị giao dịch test cho `POST /transactions/{transactionType}/{transactionId}/ratings`

Rating yêu cầu một dòng giao dịch hợp lệ trong `reputation_transactions`. Trong hệ thống tích hợp thật, giao dịch đó phải đến từ Commerce/Auction qua API/event; Identity không truy cập trực tiếp database của service khác.

Nếu hiện chỉ chạy Identity Service, chỉ thực hiện SQL fixture sau ở database local/development. Thay `THAY_BANG_UUID_BUYER_THAT` bằng `REGISTERED_USER_ID` của Buyer có thật và `THAY_BANG_UUID_SELLER_DA_DUOC_DUYET` bằng UUID của user đã có role SELLER. Không chạy khi còn nguyên placeholder. Dùng transaction ID mới mỗi lần test; ví dụ suffix `20261017-001`:

```sql
INSERT INTO public.reputation_transactions (
  transaction_type, transaction_id, buyer_user_id, seller_user_id,
  outcome, completed_at, source_event_id
)
VALUES (
  'ORDER',
  'SEED-ORDER-TEST-20261017-001',
  'THAY_BANG_UUID_BUYER_THAT',
  'THAY_BANG_UUID_SELLER_DA_DUOC_DUYET',
  'COMPLETED',
  NOW(),
  'API-TEST-EVENT-20261017-001'
)
ON CONFLICT (transaction_type, transaction_id) DO NOTHING;
```

Đây chỉ là transaction projection giả lập, không phải đơn hàng thật. Buyer và Seller phải là hai user khác nhau và cả hai User ID phải tồn tại.

### 10.5 `POST /transactions/{transactionType}/{transactionId}/ratings` — `REPUTATION.RATE`

Authorize bằng token của user participant có role/privilege `REPUTATION.RATE` (quyền thực tế phụ thuộc role assignment đã seed/được cấp), rồi gọi:

```http
POST /api/v1/transactions/ORDER/SEED-ORDER-TEST-20261017-001/ratings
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

Dùng `REGISTERED_USER_ID` hoặc một user ID có thật. Kỳ vọng `200 OK`, chứa summary chi tiết, ratings, penalties và adjustments.

### 10.7 `GET /admin/users/{id}/penalties` — `REPUTATION.PENALTY.VIEW`

Dùng user ID đã được áp dụng penalty ở mục 10.8 hoặc user có penalty thật. Không giả định fresh database có sẵn penalty fixture. Kỳ vọng `200 OK`, response có `items` và `empty`.

### 10.8 `POST /admin/users/{id}/penalties` — `REPUTATION.PENALTY.APPLY`

Chạy bằng Admin và dùng User ID của tài khoản test:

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
{ "externalDisputeId": "SUPPORT-CASE-LOCAL-20261017-001" }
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
2. Login Admin và lưu Admin token; đăng ký Buyer test, sau đó lưu user ID/token. Chỉ có Seller test sau khi seller-upgrade request được duyệt.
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


---

## 15. API bổ sung trong baseline cập nhật 17/10/2026

> Quan trọng: các endpoint trong phần này được thêm vào source candidate đã được chuẩn bị. Xác nhận chúng thực sự có trong Swagger của repository local sau khi tích hợp patch, build và khởi động lại. Nếu endpoint không xuất hiện trong Swagger, đừng coi là đã được deploy/chạy thành công.

### 15.1 Session/security management

#### `GET /me/sessions` — JWT

Gọi bằng tài khoản đã đăng nhập:

```http
GET /api/v1/me/sessions
Authorization: Bearer <accessToken>
```

Kỳ vọng `200 OK` trả `items` là các session của chính user, có ID, device/IP nếu có, thời điểm tạo/hoạt động/hết hạn/revoked, status và `isCurrent` (nếu response hiện tại có trường này). Không được trả access token, refresh token hoặc token hash.

Negative tests:

- Không token hoặc token expired: `401`.
- Dùng session ID của user khác để revoke: không được tiết lộ/xóa session của người khác; kỳ vọng `404` hoặc lỗi được định nghĩa trong implementation.
- Revoke một session đang ACTIVE: session chuyển sang revoked; request dùng token thuộc session đó phải bị từ chối ở request kế tiếp.

#### `DELETE /me/sessions/{sessionId}` — JWT

Dùng UUID session lấy từ response `GET /me/sessions`:

```http
DELETE /api/v1/me/sessions/<SESSION_UUID>
Authorization: Bearer <accessToken>
```

Kỳ vọng thành công chỉ khi session thuộc tài khoản đang gọi API. Có thể revoke session hiện tại; sau đó client phải xóa token local và đăng nhập lại. Kiểm tra audit/outbox nếu endpoint hiện được cấu hình ghi các sự kiện này.

### 15.2 Address book

Các địa chỉ trong address book là dữ liệu riêng trong Identity. Trường `address` cũ của `/me` vẫn được giữ để tương thích profile; đừng hiểu rằng PATCH `/me` tự động tạo địa chỉ trong address book.

#### `GET /me/addresses`

```http
GET /api/v1/me/addresses
Authorization: Bearer <accessToken>
```

Kỳ vọng trả về danh sách địa chỉ của user hiện tại; user mới có thể có `items: []`.

#### `POST /me/addresses`

```json
{
  "label": "Home",
  "recipientName": "QA Nexus User",
  "phone": "0912345678",
  "addressLine1": "123 Le Loi Street",
  "addressLine2": "Apartment 5",
  "ward": "Ben Nghe Ward",
  "district": "District 1",
  "province": "Ho Chi Minh City",
  "postalCode": "700000",
  "countryCode": "VN",
  "isDefault": true
}
```

Kỳ vọng `201 Created`; response trả ID địa chỉ. Nếu đây là địa chỉ đầu tiên, implementation chọn nó làm mặc định; nếu đặt `isDefault: true` cho địa chỉ khác, mặc định cũ phải được gỡ trong transaction.

#### `PATCH /me/addresses/{addressId}`

```json
{ "label": "Updated home", "addressLine2": "Floor 2" }
```

Kỳ vọng chỉ thay đổi địa chỉ thuộc user hiện tại. ID sai/không thuộc owner không được đọc hoặc sửa địa chỉ của user khác.

#### `DELETE /me/addresses/{addressId}`

Kỳ vọng soft-delete địa chỉ thuộc user hiện tại. Nếu xóa địa chỉ mặc định và còn địa chỉ khác, implementation chọn một địa chỉ còn lại làm mặc định. Gọi `GET /me/addresses` để xác nhận địa chỉ đã xóa không còn trong danh sách.

### 15.3 Một tài khoản Buyer/Seller — đăng ký và yêu cầu nâng cấp

#### Quy tắc nghiệp vụ cần kiểm thử

- Đăng ký mới tạo một user, role mặc định là `BUYER`.
- Buyer không được tự gán role `SELLER` qua request hoặc bằng mode switch.
- Buyer gửi yêu cầu nâng cấp; Admin hoặc Support Staff có `SELLER_APPLICATION.REVIEW` duyệt/từ chối.
- Khi duyệt, thêm `SELLER` cho cùng user và giữ nguyên `BUYER`; không tạo tài khoản seller mới.
- Một user chỉ có một request `PENDING` tại một thời điểm.
- Sau khi được duyệt, active mode của session hiện tại mặc định vẫn là `BUYER` cho đến khi user chủ động chuyển sang `SELLER`.

#### A. Đăng ký Buyer

Thực hiện `POST /auth/register` bằng request tại mục 5.1, dùng email/phone/identityNumber chưa tồn tại.

Kỳ vọng:

- `201 Created`.
- `data.user.id` là ID mới; lưu thành `BUYER_USER_ID`.
- Role có `BUYER`, chưa có `SELLER`.
- Gọi `GET /me/active-mode` bằng token user đó: `activeMode: "BUYER"`, `availableModes` chỉ có `BUYER`.

Nếu response `/auth/register` không trả role, gọi `GET /me` bằng token mới để xác nhận role theo contract hiện tại.

#### B. Gửi yêu cầu nâng cấp Seller

```http
POST /api/v1/me/seller-upgrade-requests
Authorization: Bearer <BUYER_ACCESS_TOKEN>
Content-Type: application/json
```

```json
{
  "shopName": "Nexus Handmade Store",
  "shopDescription": "Handmade accessories"
}
```

Kỳ vọng request mới được tạo với status `PENDING` và một request ID. Lưu `SELLER_REQUEST_ID`.

Negative tests:

- Gửi một request `PENDING` thứ hai cho cùng user: `409`.
- User không có privilege submit: `403`.
- `shopName` ngắn hơn 2 hoặc dài hơn 120 ký tự, `shopDescription` vượt giới hạn: lỗi validation `400`.

#### C. Xem và hủy yêu cầu của chính mình

```http
GET /api/v1/me/seller-upgrade-requests?page=1&limit=20
Authorization: Bearer <BUYER_ACCESS_TOKEN>
```

Kỳ vọng chỉ trả yêu cầu thuộc user hiện tại, newest-first. Một user không được xem yêu cầu của người khác bằng cách đổi ID.

Hủy request đang chờ:

```http
POST /api/v1/me/seller-upgrade-requests/<SELLER_REQUEST_ID>/cancel
Authorization: Bearer <BUYER_ACCESS_TOKEN>
```

Kỳ vọng trạng thái `CANCELLED`; không thể hủy yêu cầu đã `APPROVED`/`REJECTED`.

#### D. Admin/Support Staff duyệt hoặc từ chối

Đăng nhập một tài khoản đã có privilege `SELLER_APPLICATION.REVIEW`. Với fresh seed, Admin được cấp privilege này; Support Staff chỉ dùng được nếu có user/role Support Staff đã tạo và role mapping đúng.

Danh sách chờ duyệt:

```http
GET /api/v1/admin/seller-upgrade-requests?status=PENDING&page=1&limit=20
Authorization: Bearer <REVIEWER_ACCESS_TOKEN>
```

Duyệt:

```http
POST /api/v1/admin/seller-upgrade-requests/<SELLER_REQUEST_ID>/approve
Authorization: Bearer <REVIEWER_ACCESS_TOKEN>
```

Không cần body theo DTO hiện tại.

Kỳ vọng:

- Request chuyển `PENDING -> APPROVED`.
- User có cả `BUYER` và `SELLER`.
- Audit/outbox ghi sự kiện phù hợp.
- Duyệt lần nữa khi request đã kết thúc phải bị từ chối, thường `409`.
- Applicant không thể tự approve/reject yêu cầu của mình.

Từ chối yêu cầu bằng một request mới ở trạng thái PENDING:

```http
POST /api/v1/admin/seller-upgrade-requests/<SELLER_REQUEST_ID>/reject
Authorization: Bearer <REVIEWER_ACCESS_TOKEN>
Content-Type: application/json
```

```json
{ "reason": "Please provide a clearer store description." }
```

Kỳ vọng `REJECTED`, không cấp role `SELLER`; thiếu/lý do quá ngắn phải bị validation từ chối. Sau khi bị từ chối, user được phép gửi yêu cầu mới.

### 15.4 Active mode Buyer/Seller

#### `GET /me/active-mode`

```http
GET /api/v1/me/active-mode
Authorization: Bearer <ACCESS_TOKEN>
```

Kỳ vọng trả `activeMode`, `availableModes`, `canSwitchMode`. User chỉ có BUYER không được trả SELLER trong `availableModes`.

#### `PATCH /me/active-mode`

Chỉ sau khi xác minh user được gán role SELLER mới thử:

```http
PATCH /api/v1/me/active-mode
Authorization: Bearer <ACCESS_TOKEN>
Content-Type: application/json
```

```json
{ "mode": "SELLER" }
```

Kỳ vọng `activeMode: "SELLER"`; gọi GET xác nhận mode mới. Đổi về Buyer:

```json
{ "mode": "BUYER" }
```

Negative tests:

- Buyer chưa được duyệt yêu cầu mode `SELLER`: `403 ACCOUNT_MODE_NOT_AVAILABLE`.
- Mode khác `BUYER`/`SELLER`: validation `400`.
- Active mode không cấp quyền nghiệp vụ. Service Product/Auction/Commerce vẫn phải kiểm tra role, privilege, trạng thái tài khoản, ownership và business rules.
- Mode được lưu theo session; đổi mode trên session A không được tự thay mode của session B.

Sau khi Seller application được duyệt, nếu các service khác sử dụng role claim trong JWT, frontend nên gọi `POST /auth/refresh` bằng refresh token hiện tại và thay cả token pair bằng kết quả mới trước khi gọi Seller APIs. Không reuse refresh token cũ sau khi đã xoay.

### 15.5 Reputation history, badges và privileges

#### `GET /users/{id}/reputation/history?page=1&limit=20`

Không cần JWT theo contract public hiện tại. Dùng user ID thật.

Kỳ vọng trả lịch sử snapshot score/trust theo thứ tự mới nhất trước, có phân trang. Không trả penalty reason riêng tư hoặc token/ID nội bộ không dành cho public. User mới có thể chưa có history hoặc chỉ có baseline snapshot, tùy dữ liệu sau seed/setup.

#### `GET /users/{id}/reputation/badges`

Kỳ vọng bản hiện tại có thể trả:

```json
{
  "configured": false,
  "items": [],
  "total": 0,
  "empty": true,
  "message": "Reputation badge rules have not been configured."
}
```

Đây là placeholder có chủ đích, không phải lỗi tự động. Chưa có rule badge được Product/BA phê duyệt; không đánh dấu tính năng earn/revoke badges hoàn tất cho tới khi có catalogue và acceptance criteria.

#### `GET /users/{id}/reputation/privileges`

JWT + `REPUTATION.VIEW`; user tự xem hoặc ADMIN xem user khác:

```http
GET /api/v1/users/<USER_UUID>/reputation/privileges
Authorization: Bearer <ACCESS_TOKEN>
```

Kỳ vọng tổng hợp eligibility đối với `AUCTION.BID` và `AUCTION.CREATE`, ngưỡng reputation hiện tại và reason nếu không đủ điều kiện. Trường `transactionLimitsConfigured` có thể là `false` và `transactionLimits: null` cho tới khi business owner định nghĩa hạn mức giao dịch. Endpoint này không thay thế kiểm tra thực tế của Auction Service khi nhận bid/create auction.

### 15.6 Các frontend request không thuộc Identity

Các endpoint sau không được xem là hoàn tất chỉ vì Identity APIs hoạt động:

- **Notification settings:** frontend đang nêu `GET/PATCH /me/notification-settings`; thiết kế Notification có `GET/PUT /me/notification-preferences`. Cần thống nhất một canonical contract với owner Notification Service trước khi test Gateway.
- **Watchlist:** đề xuất Catalog Service sở hữu dữ liệu; chưa xem là API Identity.
- **Product, Category, Cart, Checkout, Order, Payment, Auction, Bidding, Settlement, Shipping:** thuộc các service tương ứng. Identity/Gateway owner kiểm tra route/proxy khi source Gateway và API thật của service đã sẵn sàng; không viết business logic các domain này vào Identity.
- **API Gateway:** file gateway source chưa nằm trong source snapshot đã rà soát. Test trực tiếp `localhost:3101` chỉ xác nhận Identity; để xác nhận Gateway cần route thực tế, thường theo port `3000` trong roadmap, và kiểm thử qua base URL Gateway đã cấu hình.

## 16. Xóa file phụ không còn dùng và file phải giữ

Bạn yêu cầu xóa database thủ công, không dùng reset script. Phần này chỉ áp dụng nếu bạn đã chép các file từ gói `project-nexus-identity-overwrite-reset.zip` vào root repository. **Không xóa các file chỉ vì chúng có tên lạ; kiểm tra `package.json`, import/reference trước.**

### Có thể xóa sau khi xác nhận không còn được `package.json` gọi tới

- `tools/reset-identity-database.cjs` — helper drop/recreate database; không cần nếu luôn reset thủ công trong pgAdmin.
- `scripts/reset-identity-database.ps1` — helper reset PowerShell; không cần nếu reset thủ công.
- `package-scripts.snippet.json` — snippet tham khảo, không phải package manifest đang dùng.
- `OVERWRITE-MANIFEST.txt` — manifest giải thích nội dung gói.
- `README-OVERWRITE-RESET-VI.md` — hướng dẫn gói overwrite/reset; có thể giữ trong docs hoặc xóa sau khi không cần nữa.

Trước khi xóa hai script reset, mở `package.json` và tìm `reset-identity-database`, `db:reset` hoặc tên file tương ứng. Nếu có npm script tham chiếu, xóa/điều chỉnh script đó cùng lúc hoặc giữ file nếu vẫn cần dùng. Không xóa file đang được import/called.

### Không xóa — các file thuộc ứng dụng và test

- `apps/identity-service/src/**` — source Identity.
- `database/identity-schema.sql` — schema nguồn dùng để tạo database sạch.
- `tools/setup-identity.cjs` — setup schema/seed/verify theo workspace, nếu đây là script được `identity:setup` gọi.
- `tools/seed-identity.cjs` — seed roles, privileges, configs và admin.
- `tools/verify-identity.cjs` — kiểm tra schema/seed.
- `tools/smoke-test-identity.cjs` — smoke tests.
- `.env` (không commit), `.env.identity.example`/`.env.example`, `package.json`, lockfile và cấu hình TypeScript.
- `database/migrations/20261017_identity_frontend_gap.sql`, `database/migrations/20261017_seller_upgrade_and_account_mode.sql`, `database/manual-apply/20261017_identity_frontend_seller_mode_full.sql`: giữ trong repository làm migration history cho database cũ. Sau khi drop và tạo DB mới từ `database/identity-schema.sql`, **không chạy các migration này lần nữa**.
- Các thư mục/source `apps/catalog-service`, `apps/commerce-service`, `apps/auction-service`, `apps/fulfillment-service`, `apps/notification-service`, `apps/reporting-service`, `apps/api-gateway` và `libs/`: không xóa; chúng không thuộc phạm vi file test guide này.

Các file ZIP đã tải về hoặc thư mục giải nén tạm bên ngoài repository có thể xóa sau khi đã sao chép/đối chiếu xong. Đừng xóa thư mục `overlay/` trong package trước khi merge các file nguồn bên trong nếu vẫn cần tích hợp chúng.

## 17. Bảng nghiệm thu cập nhật

| Nhóm | Điều kiện nghiệm thu |
|---|---|
| Auth/token | Login, refresh rotation, logout/session revoke, forgot/reset đều pass; token không bị log/response ngoài ý muốn. |
| Profile/User | `/me` và admin user APIs trả đúng user; profile cập nhật, password change, soft-delete hoạt động. |
| RBAC | 65 quyền SRS vẫn còn; 3 quyền `SELLER_APPLICATION.*` được seed thêm; BUYER không thể gọi review/admin APIs. |
| Session management | Chỉ list/revoke session của chính user; token của session đã revoke bị từ chối. |
| Address book | CRUD, ownership, default address và soft-delete hoạt động. |
| Buyer/Seller | Register tạo BUYER; request pending duy nhất; approve giữ BUYER và thêm SELLER; reject không thêm SELLER; mode theo session. |
| Reputation history | History được tạo khi score/trust thay đổi và phân trang đúng. |
| Badges | API trả placeholder rõ ràng `configured=false` đến khi rule được chốt; không tuyên bố badge engine đã hoàn tất. |
| Reputation privileges | Eligibility reflect threshold/active penalties; transaction limits chưa được tuyên bố configured khi không có policy. |
| Gateway/domain integration | Chỉ đánh dấu đạt sau khi gọi qua Gateway thực tế và service owner có API thật; Identity trực tiếp khỏe không chứng minh các route liên service hoạt động. |
| Reset/setup | Database được drop thủ công đúng tên local; setup tạo schema mới và seed/verify pass; không chạy cả fresh schema lẫn migration nâng cấp trên cùng một DB trống. |

**Nguyên tắc cuối:** API được liệt kê ở đây phản ánh contract/source candidate đã rà soát, không tự chứng minh runtime đã đạt. Nếu endpoint trả 500, lưu `requestId`, HTTP status và response đã che PII/secret; đọc terminal log rồi đối chiếu source/SRS. Không gửi JWT, refresh token, password, database credentials hoặc encryption key vào Jira/Git/chat.


## Phân trang và tìm kiếm user (bản cập nhật 28/10/2026)

`GET /api/v1/admin/users` chấp nhận `page` (mặc định `1`), `limit` (mặc định `10`, cho phép `1–100`), `search` hoặc alias `query`, `status`, `gender`, `sortBy` và `sortOrder`. Mỗi request trả đúng trang đã yêu cầu; không tải toàn bộ dữ liệu về frontend để tự phân trang. Tìm kiếm hiện tại không phân biệt hoa/thường theo full name, email và phone; mặc định sắp xếp `fullName ASC` với `id ASC` làm tie-breaker ổn định.

Ví dụ:

```http
GET /api/v1/admin/users?page=1&limit=10
GET /api/v1/admin/users?search=buyer&page=1&limit=10
GET /api/v1/admin/users?query=buyer&page=2&limit=10
```
