# Project Nexus — Identity Demo Seed v3

## Mục đích

`tools/seed-identity-demo.cjs` bổ sung dữ liệu giả lập cho Identity Service phiên bản có:

- 20 bảng Identity, gồm `user_addresses`, `user_reputation_history`, `seller_upgrade_requests` và `auth_sessions.active_mode`.
- Tài khoản Buyer mặc định; một số tài khoản demo có đồng thời `BUYER` + `SELLER` để kiểm thử chuyển chế độ.
- Quy trình seller upgrade: PENDING, APPROVED, REJECTED và CANCELLED.
- Admin và Support Staff để kiểm thử quyền duyệt.
- Địa chỉ, session lịch sử, reset-token đã hết hạn/được dùng, login attempts, audit/outbox.
- Reputation summary, rating, giao dịch/auction projection giả lập, penalty, adjustment và dispute.

**Chỉ chạy trong local/development/test. Không chạy trên production.** Dữ liệu giao dịch/reputation trong seed là fixture giả lập, không phải đơn hàng hoặc phiên đấu giá thật.

## 1. Cài file

Đặt file theo đúng đường dẫn:

```text
tools/seed-identity-demo.cjs
```

Nếu đang dùng ZIP được cung cấp, giải nén tại thư mục gốc monorepo và cho phép ghi đè file trùng tên. Script này bổ sung dữ liệu demo; không thay thế `tools/seed-identity.cjs`, vốn tạo roles, privileges, system configs và tài khoản Admin nền tảng.

## 2. Điều kiện trước khi chạy

1. PostgreSQL đang chạy.
2. `.env` ở root monorepo có `IDENTITY_DATABASE_URL`.
3. `.env` có `DATA_ENCRYPTION_KEY` dạng Base64, giải mã ra đúng 32 bytes.
4. Schema Identity hiện tại đã được tạo bởi `database/identity-schema.sql`.
5. Đã chạy setup/seed nền tảng và có tài khoản `admin@nexus.local`.
6. Không chạy với `NODE_ENV=production`.

Sau khi bạn tự tạo lại database bằng pgAdmin, chạy tại PowerShell ở root repo:

```powershell
npm install
npm run gateway:setup
npm run identity:setup
npm run identity:seed:demo
npm run identity:verify
npm run build:identity
npm run start:identity:dev
```

Chạy `npm run gateway:setup` trước để merge biến môi trường và tạo các secret có tiền tố `GENERATE_*`; hai mật khẩu `SEED_ADMIN_PASSWORD` và `SEED_DEMO_PASSWORD` được tự sinh khi còn placeholder; xem giá trị trong `.env` (không chia sẻ hoặc commit). `identity:setup` gọi verify nền tảng, còn `identity:seed:demo` là bước opt-in riêng. Không chạy migration thành phần và migration gộp lần nữa nếu schema canonical đã chứa thay đổi mới.

Mở terminal khác để test API, hoặc dùng Swagger:

```text
http://localhost:3101/docs
```

## 3. Tài khoản demo

Có 12 tài khoản demo Identity; ID UUID v4 được sinh ngẫu nhiên khi tạo mới và được giữ nguyên theo email qua các lần seed lại, cộng với tài khoản Admin nền tảng. Dataset đủ 13 user để kiểm thử trang 1 và trang 2 khi `limit=10`. Tất cả tài khoản demo dùng `SEED_DEMO_PASSWORD`; nếu biến không được đặt, code có fallback local `NexusUser123`. Nếu dùng template `.env`, hãy thay placeholder `REPLACE_WITH_A_STRONG_LOCAL_DEMO_PASSWORD` bằng một mật khẩu local và chia sẻ riêng qua kênh an toàn.

| Email | Role sau seed | Trạng thái/kịch bản |
|---|---|---|
| `admin@nexus.local` | `ADMIN` | Được tạo bởi `tools/seed-identity.cjs`; password lấy từ `SEED_ADMIN_PASSWORD` |
| `demo.buyer01@nexus.local` | `BUYER` | Buyer sạch, chưa có seller request; có address book; dùng test submit seller request và rating API |
| `demo.buyer02@nexus.local` | `BUYER` | Có seller request `PENDING`; có penalty đang hạn chế `AUCTION.BID` |
| `demo.seller01@nexus.local` | `BUYER`, `SELLER` | Seller đã được duyệt; tài khoản có thể chuyển cả hai mode |
| `demo.seller02@nexus.local` | `BUYER`, `SELLER` | Seller dual-mode được seed trực tiếp để test; không có request nâng cấp riêng trong fixture chuẩn; có penalty demo hạn chế `AUCTION.CREATE` |
| `demo.buyer03@nexus.local` | `BUYER` | Seller request `REJECTED`; có thể gửi yêu cầu mới |
| `demo.buyer04@nexus.local` | `BUYER` | Seller request `CANCELLED`; có thể gửi yêu cầu mới |
| `demo.support01@nexus.local` | `SUPPORT_STAFF` | Có quyền `SELLER_APPLICATION.REVIEW` theo seed nền tảng |
| `demo.suspended01@nexus.local` | `BUYER` | Trạng thái `SUSPENDED`; login/protected requests phải bị từ chối |
| `demo.buyer05@nexus.local` | `BUYER` | User mới, không có address; dùng kiểm tra empty state |
| `demo.seller03@nexus.local` | `BUYER`, `SELLER` | Tài khoản dual-mode thứ ba, kiểm thử search/list/role |
| `demo.support02@nexus.local` | `SUPPORT_STAFF` | Tài khoản Support Staff thứ hai để test quyền |
| `demo.support03@nexus.local` | `SUPPORT_STAFF` | Tài khoản Support Staff thứ ba để test search/pagination |

User ID được sinh ngẫu nhiên bằng `crypto.randomUUID()` khi tạo tài khoản mới. Seed tìm tài khoản theo email đã chuẩn hóa nên ID đã tồn tại được giữ nguyên qua các lần chạy lại; không có UUID demo viết tay để frontend phụ thuộc. Lấy ID hiện tại bằng `GET /api/v1/admin/users?search=<email>` hoặc từ response của API quản lý user sau khi đăng nhập Admin.


## Fixture counts in a clean Identity database

- Demo users: 12 (thêm tài khoản Admin nền tảng thành 13 users để test phân trang mặc định 10/trang).
- Seller-upgrade requests: 4 (APPROVED, PENDING, REJECTED, CANCELLED).
- Address fixtures: 4; auth-session fixtures: 4; password-reset token fixtures: 4; login-attempt fixtures: 4.
- Reputation transaction fixtures: 4; rating fixtures: 4; penalty fixtures: 4; adjustment fixtures: 4; dispute fixtures: 3.
- Audit/outbox fixtures: tối đa 4 bản ghi seed mới trên database sạch. Audit log là append-only; các audit fixture cũ trên database đã seed trước đây được giữ nguyên để không vi phạm tính bất biến. Outbox fixture IDs đã nghỉ hưu được dọn riêng khi chạy seed.

Tất cả user IDs trong seed phải qua kiểm tra định dạng UUID v4 và không được trùng nhau. Các tên alias `U1`, `U2`, ... chỉ là ký hiệu nội bộ trong script, không phải giá trị user ID gửi cho API.

## 4. Kịch bản API Buyer/Seller

Tất cả path dưới đây là path sau global prefix `/api/v1`.

### A. Buyer gửi yêu cầu mới

Đăng nhập `demo.buyer01@nexus.local`, lấy `accessToken`, rồi gọi:

```http
POST /api/v1/me/seller-upgrade-requests
Authorization: Bearer <accessToken>
Content-Type: application/json
```

```json
{
  "shopName": "QA New Demo Shop",
  "shopDescription": "Local API test for seller upgrade."
}
```

Kỳ vọng tạo trạng thái `PENDING`. Dùng chính Buyer này gửi lại ngay lần hai; kỳ vọng bị từ chối vì đã có yêu cầu đang chờ.

### B. Xem lịch sử request

```http
GET /api/v1/me/seller-upgrade-requests
Authorization: Bearer <buyerAccessToken>
```

Tài khoản có dữ liệu sẵn:
- `demo.buyer02`: PENDING
- `demo.buyer03`: REJECTED
- `demo.buyer04`: CANCELLED
- `demo.seller01`: APPROVED; `demo.seller02` có role BUYER + SELLER được seed trực tiếp nhưng không có seller-upgrade request fixture trong bộ bốn request chuẩn

### C. Admin/Support Staff duyệt hoặc từ chối

Đăng nhập `admin@nexus.local` hoặc `demo.support01@nexus.local`, sau đó:

```http
GET /api/v1/admin/seller-upgrade-requests?status=PENDING
Authorization: Bearer <adminOrSupportAccessToken>
```

Lấy `requestId` thật từ response. Để duyệt:

```http
POST /api/v1/admin/seller-upgrade-requests/<requestId>/approve
Authorization: Bearer <adminOrSupportAccessToken>
```

Để từ chối:

```http
POST /api/v1/admin/seller-upgrade-requests/<requestId>/reject
Authorization: Bearer <adminOrSupportAccessToken>
Content-Type: application/json
```

```json
{
  "reason": "Please provide more complete shop information."
}
```

Chỉ reviewer có privilege `SELLER_APPLICATION.REVIEW` được thực hiện. Khi duyệt, backend thêm `SELLER` mà không gỡ `BUYER`.

### D. Chuyển Buyer/Seller mode

Đăng nhập `demo.seller01@nexus.local` hoặc `demo.seller02@nexus.local`:

```http
GET /api/v1/me/active-mode
Authorization: Bearer <accessToken>
```

Chuyển sang Seller:

```http
PATCH /api/v1/me/active-mode
Authorization: Bearer <accessToken>
Content-Type: application/json
```

```json
{ "mode": "SELLER" }
```

Đổi lại Buyer bằng body `{ "mode": "BUYER" }`.

`demo.buyer01` chỉ có BUYER, nên yêu cầu chuyển sang SELLER phải bị từ chối. Mode là theo từng session; nó không tự cấp role hay privilege. Sau khi Admin duyệt một tài khoản mới, hãy refresh token để nhận token có role hiện hành trước khi kiểm thử tích hợp với các service khác.

## 5. Kịch bản session, address và reputation

### Session management

Đăng nhập bằng một demo account để tạo session ACTIVE thật. Sau đó:

```http
GET /api/v1/me/sessions
Authorization: Bearer <accessToken>
```

Login sẽ tạo session ACTIVE thật. Seed có bốn session giả lập REVOKED/EXPIRED. Để thu hồi một session khác do cùng user sở hữu:

```http
DELETE /api/v1/me/sessions/<sessionId>
Authorization: Bearer <accessToken>
```

Không dùng refresh token gốc từ fixture cũ; các token session được seed đều giả lập và đã revoke/hết hạn.

### Address book

```http
GET    /api/v1/me/addresses
POST   /api/v1/me/addresses
PATCH  /api/v1/me/addresses/<addressId>
DELETE /api/v1/me/addresses/<addressId>
```

`demo.buyer01` có Home (default) + Office; `demo.seller01` có Home + Pickup; `demo.buyer05` không có address để test empty response. Seed giữ đúng bốn address fixture: Home/Office của Buyer One và Home/Pickup của Seller One. Chỉ dùng ID lấy từ response API, không đoán `addressId`.

### Reputation history, badges và privileges

```http
GET /api/v1/users/<USER_ID>/reputation/history?page=1&limit=20
GET /api/v1/users/<USER_ID>/reputation/badges
GET /api/v1/users/<USER_ID>/reputation/privileges
```

History được tạo từ các `user_reputation_summaries` ban đầu và các lần score/trust được tính lại. Badge endpoint hiện có thể trả `configured=false` và `items=[]` vì chưa có catalogue/earning rules được phê duyệt; seed không bịa dữ liệu badge.

### Rating API happy path

Seed tạo fixture giao dịch giả lập:

```text
transactionType = ORDER
transactionId   = SEED-ORDER-DEMO-004
buyer           = demo.buyer01@nexus.local
seller          = demo.seller01@nexus.local
outcome          = COMPLETED
```

Seed cố ý không tạo rating của Buyer One cho giao dịch này, để có thể test:

```http
POST /api/v1/transactions/ORDER/SEED-ORDER-DEMO-004/ratings
Authorization: Bearer <buyerOneAccessToken>
Content-Type: application/json
```

```json
{
  "score": 5,
  "comment": "Local demo rating test."
}
```

Các giao dịch và rating/penalty/dispute còn lại chỉ là dữ liệu giả lập để xem public summary, ratings, admin reputation, penalty list/apply, adjustments, dispute resolve và eligibility.

- `demo.buyer02`: penalty ACTIVE cho `AUCTION.BID`.
- `demo.seller02`: penalty ACTIVE cho `AUCTION.CREATE`.
- Seed có các rating `ACTIVE`, `REMOVED`, `FLAGGED`; dispute `UPHELD`, `REMOVED` và một case đang mở.

## 6. Những phần seed này không tạo

Theo nguyên tắc service database ownership, script này **chỉ seed Identity database**. Nó không tạo:
- Notification preferences / notification delivery history.
- Watchlist sản phẩm/đấu giá.
- Product/category/images/reviews.
- Cart, checkout, order/payment/refund/invoice.
- Auction/bid/settlement records ngoài các `reputation_transactions` fixture cho Identity.
- Warehouse, inventory, shipment/tracking.
- Reputation badge thật vì chưa có quy tắc badge được phê duyệt.

Các dữ liệu trên phải được seed ở database của service tương ứng hoặc qua integration event contract. Không thêm bảng các service khác vào Identity database.

## 7. Chạy lại script có tác dụng gì?

Script có thể chạy lại để khôi phục các fixture nhận diện cố định. Nó:
- Không drop database.
- Không xóa Admin.
- Chuẩn hóa role của các tài khoản demo trong `BUYER`, `SELLER`, `SUPPORT_STAFF`, `USER`.
- Reset seller upgrade request của các tài khoản demo về các trạng thái mẫu.
- Dựng lại các địa chỉ demo có ID cố định và chọn lại default trên demo accounts.
- Upsert transaction/ratings/penalties/adjustments/disputes có ID fixture cố định.
- Tính lại reputation summaries; trigger PostgreSQL ghi history nếu score/trust thay đổi.
- Không tạo refresh/reset token còn sử dụng được.

Các dòng do API test tạo ra ngoài những fixture cố định có thể vẫn còn. Nếu cần trạng thái sạch hoàn toàn, tạo lại Identity database theo quy trình phát triển của nhóm rồi chạy `npm run identity:setup` và demo seed.

## 8. Checklist sau khi chạy

```powershell
node tools/verify-identity.cjs
node tools/seed-identity-demo.cjs
npm run build:identity
npm run identity:smoke
```

Nếu chạy smoke test sau khi seed, hãy xác nhận:
- Buyer/Seller mode endpoints.
- Seller request submit/list/cancel, admin/support list/approve/reject.
- Session list/revoke.
- Address CRUD và default address.
- Reputation history, badges, privileges/eligibility, ratings, penalties, adjustments và dispute.
- Suspended user không đăng nhập được.
- User thường không thể xem hoặc thay đổi tài nguyên của user khác.
