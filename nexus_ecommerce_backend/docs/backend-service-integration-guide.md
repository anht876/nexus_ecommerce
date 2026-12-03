# Nexus Backend — hướng dẫn giao tiếp giữa các service

> Cập nhật theo source snapshot được cung cấp ngày 22/11/2026. Tài liệu mô tả hợp đồng đang có trong source, phân biệt rõ API đã triển khai và API liên service còn thiếu. Không coi việc Gateway có route hoặc token hợp lệ là bằng chứng workflow nghiệp vụ đã hoàn chỉnh.

## 1. Quy tắc kiến trúc

- Frontend chỉ gọi **API Gateway**: `http://localhost:3000/api/v1`. Không gọi trực tiếp các cổng Identity/Catalog/Commerce/... từ trình duyệt.
- Swagger Gateway: `http://localhost:3000/api/docs`; OpenAPI JSON: `http://localhost:3000/api/docs-json`.
- Route policy, quyền và ánh xạ route nằm trong `apps/api-gateway/src/gateway-routes.ts`; forwarding nằm trong `api-gateway.service.ts`; tài liệu/status route được dựng ở `gateway-openapi.ts`.
- Mỗi service sở hữu database riêng. Không truy vấn/join trực tiếp bảng của service khác; trao đổi bằng HTTP API hoặc event contract có phiên bản, timeout và xử lý lỗi rõ ràng.
- Các port mặc định khi chạy local: Gateway `3000`, Identity `3101`, Commerce `3102`, Catalog `3103`, Auction `3104`, Fulfillment `3105`, Notification `3106`, Reporting `3107`. Dịch vụ nội bộ không nên mở public ra Internet.
- Khi service chưa triển khai endpoint đích, không giả lập hợp đồng bằng endpoint gần giống. Hãy phối hợp với owner service để chốt DTO, trạng thái, idempotency và version trước khi bật luồng gọi.

## 2. Gọi API qua Gateway

### 2.1 Đăng nhập và Bearer token

Ví dụ đăng nhập local bằng PowerShell:

```powershell
$body = @{ username = 'admin@nexus.local'; password = $env:SEED_ADMIN_PASSWORD } | ConvertTo-Json
$login = Invoke-RestMethod -Method Post `
  -Uri 'http://localhost:3000/api/v1/auth/login' `
  -ContentType 'application/json' -Body $body
$token = $login.data.accessToken
$headers = @{ Authorization = "Bearer $token" }
```

Nếu response từ Identity có envelope `data/meta/error`, lấy token từ `data.accessToken`. Với API yêu cầu đăng nhập, gửi `Authorization: Bearer <accessToken>`. Gateway kiểm tra phiên/token và privilege theo route policy; service đích có thể tiếp tục xác minh chữ ký JWT và quyền. Không đưa token hoặc secret vào mã nguồn, commit, URL query hay log.

### 2.2 Tìm user có phân trang do client điều khiển

```powershell
# 20 user/trang, trang 1
Invoke-RestMethod -Headers $headers `
  'http://localhost:3000/api/v1/admin/users?search=buyer&page=1&limit=20'

# Trang 2 với cùng bộ lọc và cùng page size
Invoke-RestMethod -Headers $headers `
  'http://localhost:3000/api/v1/admin/users?search=buyer&page=2&limit=20'

# Alias query và page size nhỏ hơn
Invoke-RestMethod -Headers $headers `
  'http://localhost:3000/api/v1/admin/users?query=buyer&page=1&limit=5'
```

- `page` là số trang bắt đầu từ `1`, mặc định `1`.
- `limit` do client yêu cầu, mặc định `10`, cho phép số nguyên `1–100`. Giá trị ngoài phạm vi hoặc không phải số nguyên bị DTO từ chối với HTTP 400.
- `search` và alias `query` tìm không phân biệt chữ hoa/thường theo họ tên, email và số điện thoại. Nếu cả hai có nội dung, `search` được ưu tiên; nếu `search` rỗng thì dùng `query`.
- Giữ nguyên bộ lọc, sort và `limit` khi chuyển trang; chỉ thay `page`. Backend trả `data.pagination` gồm `page`, `limit`, `total`, `totalPages`.
- Đường dẫn tìm user yêu cầu quyền `USER.LIST`. Việc search user không bỏ qua kiểm tra quyền để đổi mật khẩu/cập nhật hồ sơ; thao tác sau đó vẫn cần quyền tương ứng như `USER.CHANGE_PASSWORD` hoặc `USER.UPDATE`.

### 2.3 Theo dõi trạng thái Gateway/upstream

```powershell
Invoke-RestMethod 'http://localhost:3000/api/v1/_gateway/routes' | ConvertTo-Json -Depth 12
Invoke-RestMethod 'http://localhost:3000/api/v1/_gateway/upstreams' | ConvertTo-Json -Depth 12
```

- `/_gateway/routes` báo policy, privilege/role và `upstreamSourceStatus` (`implemented`, `partial`, `smoke-only`, `policy-only`).
- `/_gateway/upstreams` kiểm tra khả năng gọi được HTTP probe. `reachable` chỉ có nghĩa là probe phản hồi, không xác nhận endpoint nghiệp vụ hoặc database-flow đã hoạt động.
- Khi nhận lỗi 403 `GATEWAY_POLICY_NOT_CONFIGURED`, không mở route theo kiểu catch-all. Xác minh controller, HTTP method, privilege SRS và quyền ở service đích trước khi thêm policy.

## 3. Giao tiếp service-to-service qua Gateway internal proxy

Internal proxy là **hợp đồng allowlist**, không phải public API cho frontend. Base path là `/internal/v1/{target}/{logical-path}`. Gửi cả hai header:

```http
X-Calling-Service: commerce
X-Service-Token: <giá trị SERVICE_TOKEN_COMMERCE, tối thiểu 32 ký tự ngẫu nhiên>
```

Token phải trùng `SERVICE_TOKEN_<CALLER>` trong cấu hình Gateway; các token không được dùng chung giữa caller khác nhau. Có thể truyền Bearer token người dùng nếu hợp đồng cần giữ user context, nhưng token người dùng không thay thế xác thực service.

### Allowlist được cấu hình hiện tại

| Caller | Target | Method/path cho phép | Ghi chú |
|---|---|---|---|
| Commerce | Catalog | `GET /products`, `GET /products/{id}`, `GET /categories`, `GET /categories/{id}` | Proxy thêm upstream prefix `/api/v1` khi gọi Catalog. |
| Auction | Identity | `GET /internal/service-auth/users/{id}/reputation/eligibility` hoặc `/privileges` | Identity có internal guard. Auction hiện có `AuctionServiceController`; tuy nhiên `AuctionEligibilityService` đang gọi Identity trực tiếp qua `IDENTITY_BASE_URL` với `GATEWAY_INTERNAL_SECRET`, không đi qua Gateway internal proxy. Rule allowlist này là contract sẵn có, không chứng minh Auction đang sử dụng proxy. |

Ví dụ cấu trúc URL cho request nội bộ (chỉ dùng bởi service có network access và credential đã cấu hình):

```text
GET http://127.0.0.1:3000/internal/v1/catalog/products?search=phone
X-Calling-Service: commerce
X-Service-Token: <SERVICE_TOKEN_COMMERCE>
```

Request không khớp caller + target + HTTP method + path allowlist sẽ bị từ chối. Không thêm rule cho endpoint chưa tồn tại ở target, và không expose internal proxy cho frontend.

## 4. Các hợp đồng HTTP trực tiếp mà Commerce đang gọi

Hai client dưới đây gọi URL service trực tiếp (`CATALOG_API_URL`, `FULFILLMENT_API_URL`), không đi qua Gateway internal proxy. URL mặc định trong local `.env.all.example` được đặt theo các port host-process; việc sửa URL **không tự tạo endpoint bị thiếu**.

### 4.1 Commerce → Catalog: SKU snapshot — ĐÃ CÓ INTERNAL ENDPOINT

`CatalogSkuClient` gọi:

```http
GET {CATALOG_API_URL}/internal/skus/{skuId}
```

Contract mà Commerce hiện đang mong đợi:

```json
{
  "data": {
    "skuId": "<same-sku-id>",
    "status": "ACTIVE",
    "unitPriceAmount": "125000",
    "currencyCode": "VND",
    "productSnapshot": { "shopId": "shop-123" },
    "availableStock": 5
  }
}
```

Endpoint đã tồn tại trong `SkusInternalController`, được loại khỏi public Swagger và không được expose qua Gateway. `SkusInternalService` trả về `skuId`, `status`, `unitPriceAmount`, `currencyCode` và `productSnapshot`; `availableStock` hiện có thể vắng mặt. Commerce client chấp nhận trường này optional và chỉ kiểm tra tồn kho ở bước merge/checkout khi Catalog có cung cấp. `status` phải là `ACTIVE` để Commerce chấp nhận SKU. Không dùng `POST /api/v1/skus/verify` thay thế vì request/response khác nhau.

**Giới hạn bảo mật cần owner Catalog/Commerce xử lý:** Catalog `InternalServiceGuard` đọc `X-Service-Token`, nhưng `CatalogSkuClient` hiện không gửi header này; guard cũng cho phép request thiếu token ngay cả khi `SERVICE_TOKEN_COMMERCE` được cấu hình và chỉ ghi warning. `start-all.cjs` không chuyển caller token vào Catalog process. Do không được phép sửa source Catalog/Commerce trong lần cập nhật này, giữ endpoint trong mạng backend riêng, không mở port Catalog ra Internet và không thêm route public Gateway. Cần thay đổi đồng bộ guard + client ở một nhiệm vụ được hai owner cho phép.

### 4.2 Commerce → Fulfillment: inventory reservation — ĐÃ CÓ INTERNAL ENDPOINT

Commerce hiện gọi:

```http
POST {FULFILLMENT_API_URL}/internal/inventory/reservations
Authorization: Bearer <FULFILLMENT_API_TOKEN>
Idempotency-Key: <checkoutSessionId>
Content-Type: application/json
```

Body hiện tại:

```json
{
  "reservationId": "<checkoutSessionId>",
  "checkoutSessionId": "<checkoutSessionId>",
  "buyerUserId": "<buyerUserId>",
  "ttlMinutes": 30,
  "items": [{ "skuId": "<skuId>", "quantity": 2 }]
}
```

Response thành công bắt buộc có `data.reservationId` đúng bằng checkout session ID, `data.status = "RESERVED"` và `data.expiresAt` là thời gian tương lai theo ISO-8601. HTTP 409 biểu thị không giữ được tồn kho. Gọi lại cùng idempotency/reservation ID không được giữ hàng trùng hai lần.

Giải phóng reservation:

```http
DELETE {FULFILLMENT_API_URL}/internal/inventory/reservations/{reservationId}
Authorization: Bearer <FULFILLMENT_API_TOKEN>
Idempotency-Key: release:<reservationId>
```

Các endpoint này đã tồn tại trong `ReservationsController`, nằm dưới `/internal/*`, được loại khỏi Swagger và không được expose qua Gateway public. `CreateReservationDto` yêu cầu `reservationId` UUIDv4, `ttlMinutes` từ 1 đến 1440 và danh sách item không rỗng; client Commerce hiện gửi đủ các trường bắt buộc. Response interceptor Fulfillment bọc `ReserveResult` trong `data`, khớp với schema mà Commerce client kiểm tra. `DELETE` có thể trả 404 khi reservation không tồn tại; Commerce xử lý trường hợp đó như đã giải phóng.

Guard Fulfillment nhận `Authorization: Bearer <token>` và so khớp với `SERVICE_TOKEN_COMMERCE`. Trước cập nhật này, `start-all.cjs` loại toàn bộ service token khỏi tiến trình Fulfillment, trong khi Commerce client đọc tên biến riêng `FULFILLMENT_API_TOKEN`; vì vậy shared credential không được chuyển đúng đến hai process. Root `gateway:setup` và `start-all.cjs` hiện đồng bộ alias này, truyền cùng `SERVICE_TOKEN_COMMERCE` cho Commerce client và Fulfillment guard, không chia sẻ token này với service khác. Với chạy từng service riêng, bảo đảm `FULFILLMENT_API_TOKEN` của Commerce bằng `SERVICE_TOKEN_COMMERCE` của Fulfillment. Không dùng `SERVICE_TOKEN_FULFILLMENT`: đó là token nhận diện Fulfillment khi Fulfillment gọi Gateway internal proxy, không phải credential của Commerce.

Fulfillment cũng có `POST /internal/inventory/allocations/plan`; đây là API nội bộ, không phải endpoint thay thế reservation và không được Gateway public expose. Các route inventory user-facing khác vẫn là nhóm route duy nhất Fulfillment được Gateway proxy.

## 4.3 Identity → Notification: password-reset email — CHƯA HOÀN THIỆN END-TO-END

Notification source hiện có SendGrid email adapter, template renderer, dispatch/delivery log và webhook xác minh chữ ký. Tuy nhiên, các thành phần đó chỉ gửi email khi Notification nhận được một notification/event hợp lệ; hiện không có HTTP endpoint public kiểu `POST /send-email` để Identity gọi trực tiếp.

Luồng Identity hiện tại:

1. `POST /auth/forgot-password` trả cùng thông điệp generic để tránh tiết lộ email có tồn tại hay không.
2. Với email hợp lệ, Identity tạo token ngẫu nhiên, chỉ lưu hash vào reset-token table, thiết lập thời hạn và tạo outbox intent `PasswordResetRequested`; raw token được mã hóa trong payload.
3. Outbox này chưa được publish bằng shared `@nexus/event-bus` contract; `PasswordResetRequested` chưa nằm trong registry/topology, và Notification chưa có handler/template chuyên biệt.
4. `UserPasswordReset` là event sau khi đổi mật khẩu thành công, không thể dùng để gửi link/mã reset trước đó.

Vì vậy, tuyệt đối không gửi token qua query string/log, không đưa SendGrid API key vào Identity, và không bật cờ giả rằng email đã gửi. Để hoàn thiện cần phối hợp owner của Identity + Notification + event-bus: duyệt schema `PasswordResetRequested` có recipient và reset URL/token payload an toàn, triển khai durable Identity outbox relay, đăng ký Notification consumer handler, render email và chạy test E2E.

## 5. Các endpoint đang được Gateway công bố

| Service | Route/nghiệp vụ hiện có | Hạn chế quan trọng |
|---|---|---|
| Identity | Auth, profile, sessions, user/role/admin, reputation và seller upgrade workflow | Forgot-password tạo token ngẫu nhiên, lưu hash, tạo encrypted outbox intent; chưa có shared event contract/publisher/Notification handler nên chưa gửi reset email end-to-end. |
| Catalog | Product CRUD/status/images/SKUs, category CRUD/read, search/discovery, `POST /skus/verify` | Có thêm `GET /internal/skus/{skuId}` cho Commerce; endpoint nội bộ không đi qua Gateway. Client hiện chưa gửi `X-Service-Token` và Catalog guard đang cho phép thiếu token, nên cần harden đồng bộ ở owner Catalog/Commerce. |
| Commerce | Cart, checkout quote/get/confirm/cancel, promotions, payment-intents/webhooks, PayOS payment-link status (`GET /payments/{orderCode}`) and cancel (`POST /payments/{orderCode}/cancel`), order cancel/refund, invoices | `orderCode` được truyền dưới dạng path string; Commerce xác thực giá trị là số nguyên dương an toàn (1–16 chữ số). Contract nội bộ Catalog/Fulfillment đã có; xem mục 4 để biết cấu hình/auth và giới hạn. |
| Reporting | KPI, freshness, admin overview/daily/events, report exports/download | Gateway yêu cầu `REPORT.VIEW` cho KPI/freshness và export/admin-report routes. Riêng `GET /reports/exports/{id}/download` dùng signed query token có thời hạn 15 phút nên được phép không cần Bearer token. `KpiController` không có guard cho KPI/freshness hoặc event-ingest; consumer/rebuild cũng chưa có guard. Gọi thẳng port Reporting có thể bỏ qua Gateway. Route ghi/consumer không được expose qua Gateway; giữ port private và yêu cầu owner thêm auth. |
| Auction | Auction create/list/detail, bid history/place bid, cancellation/admin cancellation, invitation management | Có 10 business route trong `AuctionServiceController`, được Gateway policy bảo vệ theo `AUCTION.*`; scheduler metrics vẫn là endpoint giám sát nội bộ, không expose qua Gateway. |
| Fulfillment | Inventory adjustment/balance/SKU/movement; internal reservation/release/commit và allocation plan | Reservation/allocation đã có controller dưới `/internal/*`, dùng service-token guard và không expose qua Gateway public. Public Gateway chỉ expose nhóm inventory user-facing được policy kiểm soát. |
| Notification | Preferences, notification history/unread count/mark read, event logs, device tokens, SendGrid webhook | SendGrid email adapter tồn tại bên trong dispatcher; không có public HTTP API để gọi gửi mail tùy ý. Webhook yêu cầu ECDSA signature; reset-password từ Identity chưa được nối qua event consumer. |

Các API ghi dữ liệu cần Bearer token, privilege/role thích hợp và payload theo DTO của controller. Public PayOS webhook `POST /api/v1/payments/webhooks/payos` là ngoại lệ: endpoint được đánh dấu anonymous ở Gateway nhưng Commerce xác minh chữ ký trong payload bằng PayOS SDK và `PAYOS_CHECKSUM_KEY`. Không gọi webhook này từ frontend thông thường. Các provider khác dùng HMAC timestamp vẫn cần `X-Payment-Signature`, `X-Payment-Timestamp` và `PAYMENT_WEBHOOK_SECRET`.

## 6. Quy tắc cho người triển khai endpoint mới

1. Owner target service định nghĩa contract trước: method/path, DTO, response envelope, lỗi HTTP, auth, timeout, idempotency, version và event nếu có.
2. Thêm endpoint/controller và test trong source của **service sở hữu endpoint**; không sửa DB của service khác.
3. Nếu endpoint public cho frontend, thêm một Gateway policy rõ ràng trong `gateway-routes.ts`, privilege/role thực tế, namespace resolver nếu đó là namespace mới, OpenAPI/status/examples trong `gateway-openapi.ts`, và test route/auth/Swagger.
4. Nếu endpoint là internal, ưu tiên service auth riêng, giữ service port private, chỉ allowlist method/path chính xác; không sử dụng public controller như internal contract nếu auth/payload không phù hợp.
5. Bổ sung smoke/unit/integration tests, tài liệu API của owner service, guide này và bảng audit; kiểm chứng `npm run build:<service>`, `npm run build:gateway`, và test thích hợp trước khi merge.
6. Mọi service call phải có timeout, validate schema của response, map lỗi upstream rõ ràng, propagate `x-request-id`, và idempotency cho lệnh có side effect.

## 7. Quyền và cấu hình bí mật

- `JWT_SECRET`, `JWT_ISSUER`, `JWT_AUDIENCE` phải nhất quán giữa Identity và các service đang tự xác thực JWT (hiện bao gồm Commerce, Catalog và Reporting).
- `SERVICE_TOKEN_<CALLER>` dành riêng cho xác thực caller khi đi qua Gateway internal proxy; không phải token người dùng.
- `SERVICE_TOKEN_COMMERCE` là caller credential mà Fulfillment kiểm tra. `FULFILLMENT_API_TOKEN` chỉ là tên biến tương thích mà Commerce client hiện đọc; `gateway:setup` đồng bộ hai giá trị và `start-all.cjs` chuyển token chỉ vào Commerce + Fulfillment. Không thay bằng `SERVICE_TOKEN_FULFILLMENT`, vì token đó đại diện cho caller Fulfillment khi gọi Gateway internal proxy.
- Giữ `IDENTITY_DATABASE_URL`, `CATALOG_DATABASE_URL`, `COMMERCE_DATABASE_URL`, `REPORTING_DATABASE_URL` trong process sở hữu database tương ứng. Không commit `.env`, access token, signing secret, encryption key hoặc credential dùng thật.
