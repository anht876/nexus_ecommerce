# Project Nexus — Thiết kế Backend bằng NestJS

**Nguồn yêu cầu chính:** *Project Nexus — Software Requirement Specification, Version 1.0 (HCM, Apr 2026)*  
**Loại tài liệu:** Backend Architecture & Detailed Design  
**Trạng thái:** Baseline thiết kế triển khai, truy vết theo Project Nexus SRS v1.0.

> Quy ước: **[SRS]** là yêu cầu truy vết từ SRS; **[DESIGN]** là lựa chọn triển khai backend trong baseline này. Tài liệu giữ nguyên SRS làm nguồn yêu cầu, không viết lại nội dung SRS.

---

## 1. Tóm tắt kiến trúc đề xuất

### 1.1 Phạm vi backend phải đáp ứng

Theo SRS, Nexus là marketplace thương mại điện tử kết hợp đấu giá, có các nhóm chức năng:

1. Tài khoản, xác thực, phân quyền, quản lý role.
2. Reputation: rating/review giữa người mua/người bán, điểm uy tín, trust level, penalties, lịch sử giao dịch và xét đến tranh chấp.
3. Notification, event log, health check của message broker.
4. Catalog: product, category, search, filter, sort, discovery.
5. Commerce: cart, checkout, payment, order lifecycle, cancellation/refund, invoice/receipt, idempotency.
6. Auction: quản lý phiên, quyền tham gia, bid, concurrency, outbid, anti-sniping, settlement và payment deadline.
7. Fulfillment: inventory theo SKU và warehouse, reservation/ledger/picking/packing, shipping đa carrier.
8. Cấu hình hệ thống, audit log, health/metrics/tracing, vận hành/deployment và retention.

Thiết kế bao phủ toàn bộ phạm vi SRS, bao gồm cả promotions/discount codes, product reviews, hỗ trợ inquiries/complaints/disputes và báo cáo tổng hợp cho Admin. Những nhóm chức năng này được triển khai bằng module, API, dữ liệu và event contract cụ thể trong các phần dưới.

### 1.2 Kiến trúc tổng quan

**[DESIGN]** Dùng **NestJS monorepo** với các ứng dụng có ranh giới bounded context rõ ràng. Để tuân thủ yêu cầu database ownership trong SRS, các service nghiệp vụ có database riêng và không truy cập bảng/database của service khác.

```mermaid
flowchart TB
    Client[Web client / Seller portal / Admin portal]
    Gateway[API Gateway / BFF\nNestJS]
    Identity[User & Identity Service]
    Catalog[Catalog Service]
    Commerce[Commerce Service\nCart / Checkout / Payment / Order]
    Auction[Auction Service\nAuction / Bidding / Settlement]
    Fulfillment[Fulfillment Service\nInventory / Warehouse / Shipping]
    Notify[Notification Service\nNotifications / Event Logs / Health]
    Reports[Reporting Service\nAdmin Aggregate Reports]
    Broker[(RabbitMQ Message Broker)]
    Redis[(Redis cache / rate limit / hot auction cache)]
    UDB[(Identity DB)]
    CDB[(Catalog DB)]
    ODB[(Commerce DB)]
    ADB[(Auction DB)]
    FDB[(Fulfillment DB)]
    NDB[(Notification & Event Log DB)]
    RDB[(Reporting Read DB)]
    Pay[Payment Gateway\nStripe]
    Carrier[Carrier APIs\nGHN / GHTK]
    Mail[Email Provider]
    Push[Push Provider]

    Client --> Gateway
    Gateway --> Identity
    Gateway --> Catalog
    Gateway --> Commerce
    Gateway --> Auction
    Gateway --> Fulfillment
    Gateway --> Reports
    Identity --- UDB
    Catalog --- CDB
    Commerce --- ODB
    Auction --- ADB
    Fulfillment --- FDB
    Notify --- NDB
    Reports --- RDB
    Identity <--> Broker
    Catalog <--> Broker
    Commerce <--> Broker
    Auction <--> Broker
    Fulfillment <--> Broker
    Notify <--> Broker
    Reports <--> Broker
    Auction --- Redis
    Catalog --- Redis
    Gateway --- Redis
    Commerce --> Pay
    Fulfillment --> Carrier
    Notify --> Mail
    Notify --> Push
```

### 1.3 Vì sao không gộp thành một database dùng chung?

SRS 4.1 quy định mỗi service phải tự sở hữu dữ liệu, không được truy cập database/schema/table do service khác quản lý. Vì vậy:

- Catalog không đọc trực tiếp bảng `orders` hoặc `inventory`.
- Auction không ghi trực tiếp `orders`; nó phát settlement event/command để Commerce tạo order.
- Commerce không sửa inventory tables; nó yêu cầu Fulfillment reserve/release/commit qua API/event.
- Notification tiêu thụ event để tạo notification/event log; các service khác không ghi thẳng bảng notification.
- Dữ liệu hiển thị liên-service được lấy qua API hoặc bản sao read-model/eventual-consistency có chủ sở hữu rõ ràng.

### 1.4 Triển khai ban đầu và khả năng mở rộng

- **[DESIGN]** Monorepo giúp chia sẻ contract, eslint/tsconfig, test utilities, nhưng vẫn build/deploy từng app độc lập.
- Có thể phát triển local bằng Docker Compose và triển khai bằng Docker; Kubernetes hoặc nền tảng tương đương khi đủ năng lực vận hành, như SRS yêu cầu.
- Chọn **RabbitMQ** làm message broker cho baseline triển khai; dùng durable quorum queues, publisher confirms, retry queue, dead-letter queue và một queue riêng cho từng consumer. Tách broker theo môi trường; health check và alert được cấu hình ngay từ đầu.
- **Không dùng Redis làm nguồn sự thật duy nhất cho bid/inventory/payment.** Redis hỗ trợ cache/rate-limit/optimization; dữ liệu xác nhận phải được lưu bền vững trong DB trước khi báo thành công.

---

## 2. Stack công nghệ đề xuất

| Thành phần | Đề xuất | Lý do / lưu ý |
|---|---|---|
| Runtime/API | Node.js LTS + NestJS + TypeScript | Phù hợp module hóa, REST API, workers và tích hợp event. Pin Node.js LTS, NestJS và dependency versions trong lockfile của repository. |
| Monorepo | NestJS workspace hoặc Nx | Quản lý nhiều `apps/` và `libs/`, build/test theo service. |
| HTTP adapter | Express mặc định; benchmark Fastify nếu cần | Không chọn dựa trên giả định; kiểm thử SLA trước khi quyết định. |
| Database | PostgreSQL, một database và credential riêng cho mỗi service | Transactions, constraints, row locks và unique indexes cho dữ liệu quan hệ. |
| ORM | Prisma dùng thống nhất cho các service; raw SQL chỉ cho critical paths có test | Typed queries, migrations thuộc service; bid/inventory dùng locking/conditional update rõ ràng. |
| Cache / coordination | Redis | Cache, distributed rate limit, session activity, hot-auction optimization; không thay thế DB durable. |
| Message broker | RabbitMQ | Durable quorum queues, publisher confirms, retry/DLQ, queue riêng theo consumer và health checks. |
| Validation | DTO + `class-validator`/`class-transformer`, `ValidationPipe` | Validate đầu vào đồng bộ, từ chối field không cho phép. |
| Authentication | OAuth 2.0 Authorization Code + PKCE, JWT access token, rotating refresh token | Identity Service phát token; service xác minh issuer/audience/expiry và session state. |
| API docs | OpenAPI/Swagger tại từng service hoặc gateway | SRS bắt buộc contract rõ, versioned và documented. |
| Logs / metrics / traces | Structured logger + OpenTelemetry-compatible tracing + metrics backend | Có trace ID, p95/p99, request/error rate, alerts. Metrics/log/trace exporters được cấu hình theo môi trường và tương thích OpenTelemetry. |
| Jobs | Durable worker + RabbitMQ delayed/retry queues và persistent job tables | Auction start/end, reservation expiry, payment deadline, notification retry và carrier polling không mất lịch sau restart/scale-out. |
| Test | Jest, e2e tests, contract tests, load tests | Target unit test coverage ≥70% theo SRS; cần thêm integration/load test cho critical flows. |
| Deploy | Docker, CI/CD, rolling/blue-green deployment | Theo SRS; secrets từ secret manager, backup daily, RTO/RPO định nghĩa. |

NestJS cung cấp các cơ chế module/provider, validation, guards, queues, OpenAPI, health checks và observability để tổ chức các phần trên; chọn cách triển khai cụ thể theo phiên bản đã pin của framework. Tài liệu tham khảo chính thức: [NestJS Documentation](https://docs.nestjs.com/techniques), [Guards](https://docs.nestjs.com/guards), [OpenAPI](https://docs.nestjs.com/openapi).

---

## 3. Phân rã service và module NestJS

### 3.1 API Gateway / BFF — không sở hữu nghiệp vụ cốt lõi

**Trách nhiệm**

- Là entry point `/api/v1` cho web client.
- Xác thực token sớm (hoặc chuyển token để service xác minh lại theo mô hình đã chốt), rate limiting, request ID/correlation ID, CORS, API version routing.
- Tổng hợp một số response read-only nếu cần; không chứa luật nghiệp vụ hoặc transaction liên database.
- Không được bypass RBAC ở service. Service sở hữu nghiệp vụ vẫn phải kiểm tra quyền/object ownership.

**Module gợi ý**: `GatewayModule`, `ProxyModule`, `RateLimitModule`, `CorrelationIdModule`, `HealthModule`, `OpenApiModule`.

### 3.2 User & Identity Service

**Module**

- `UsersModule`: tạo, xem, sửa, tìm kiếm/lọc/sắp xếp, soft-delete user, admin user management.
- `AuthModule`: login, logout, refresh, forgot/reset password, login-attempt handling, session/refresh-token lifecycle.
- `ProfilesModule`: profile của chính mình, đổi password.
- `RolesModule`: CRUD role, gán privileges, role assignment.
- `RbacModule`: permission catalog, permission guard/decorator, kiểm tra role + privilege.
- `ReputationModule`: score, trust level, transaction summary, eligibility rules.
- `RatingsModule`: rating giữa buyer/seller sau giao dịch; liên kết transaction/auction/order.
- `PenaltiesModule`: vi phạm, penalty, hạn chế tạm thời, lịch sử penalty.
- `SupportCasesModule`: tạo và xử lý inquiries/complaints/disputes, gán Support Staff, trao đổi phản hồi, lưu bằng chứng, liên kết order/auction/rating và đóng case theo trạng thái.
- `AuditModule`: audit các thay đổi user, role, reputation, penalties và support case.
- `ReportsIntegrationModule`: phát facts tối thiểu qua event để Reporting Service dựng số liệu tổng hợp; không cung cấp raw tables cho service khác.

**Database owner**: Identity DB. Các service khác chỉ nhận public user ID, role/eligibility projections hoặc gọi API/event; không truy cập DB này trực tiếp.

### 3.3 Catalog Service

**Module**

- `ProductsModule`: CRUD product, status transitions, image validation, owner/seller checks.
- `ProductSkuModule`: SKU/variant/catalog identifiers; inventory thực tế do Fulfillment sở hữu.
- `CategoriesModule`: CRUD category, cây category tối đa độ sâu config.
- `ProductSearchModule`: tìm kiếm, filter, sort, pagination.
- `DiscoveryModule`: ranking/browse theo popularity hoặc auction timing.
- `ProductReviewsModule`: buyer review sản phẩm sau khi order hoàn thành; unique theo order item/reviewer, điểm 1–5, comment tùy chọn, moderation và aggregate rating riêng, không trộn với reputation buyer/seller.
- `CatalogProjectionModule`: tiêu thụ sự kiện order/bid để cập nhật popularity; eventual consistency được phép theo SRS.

**Database owner**: Catalog DB. Catalog chỉ giữ thông tin mô tả SKU, không giữ số lượng tồn kho có thẩm quyền.

### 3.4 Commerce Service

**Module**

- `CartsModule`: lifecycle, guest cart, add/update/remove, merge cart, expiration.
- `PricingModule`: subtotal, tax, discounts, shipping estimate, price revalidation.
- `CheckoutModule`: validate cart, địa chỉ giao hàng, phương thức trả tiền, checkout timeout, reservation coordination.
- `PaymentsModule`: payment intent/request, provider adapter (Stripe theo default), callback/webhook, retry/reconciliation.
- `OrdersModule`: tạo order từ checkout hoặc auction settlement, snapshot sản phẩm/giá, state machine, history.
- `RefundsModule`: cancel eligible order, refund request/processing/tracking.
- `InvoicesModule`: tạo invoice/receipt, phát event để gửi notification.
- `IdempotencyModule`: khóa/idempotency record cho order creation/payment/refund callbacks.
- `PromotionsModule`: campaign, discount code, eligibility, validity window, min cart amount, fixed/percentage discount, max discount, global/user usage limits, redemption ledger và hoàn/nhả lượt dùng khi order hủy theo trạng thái thanh toán.

**Database owner**: Commerce DB. Payment DB/log chỉ lưu provider reference/token an toàn, không lưu PAN/CVV.

### 3.5 Auction Service

**Module**

- `AuctionsModule`: create/configure/list/view/cancel/admin cancel, visibility/access policy.
- `AuctionEligibilityModule`: seller active status, reputation, active-auction limit, product eligibility.
- `BidsModule`: bid validation, atomic write, history, highest bid, outbid detection.
- `AntiSnipingModule`: extension near auction end và extension limits.
- `AuctionSchedulerModule`: start/end processing bền vững, có thể chạy nhiều worker mà không xử lý hai lần.
- `SettlementModule`: winner/no-winner, settlement record, notify Commerce, payment deadline, timeout event, finalize.
- `AuctionEventsModule`: transactional outbox/inbox/deduplication.

**Database owner**: Auction DB. Mọi bid có kết quả chấp nhận phải được lưu bền vững; không phụ thuộc riêng vào memory/Redis.

### 3.6 Fulfillment Service

**Module**

- `WarehousesModule`: warehouse CRUD/quản lý trạng thái; CRUD quản trị cần được thiết kế theo quyền admin/support phù hợp.
- `InventoryModule`: tồn theo SKU × warehouse, quantity invariants, điều chỉnh tồn.
- `ReservationsModule`: reserve/release/expire/commit, TTL, idempotency.
- `StockAllocationModule`: phân bổ theo kho và giới hạn số kho/order.
- `InventoryLedgerModule`: ledger append-only/immutable.
- `PickingModule`: pick reserved inventory.
- `PackingModule`: trạng thái pack và chuẩn bị shipment.
- `ShippingModule`: quote/orchestration/selection, quản lý shipment.
- `CarrierAdaptersModule`: adapter interface và từng adapter GHN/GHTK.
- `CarrierCallbacksModule`: xác thực callback, status mapping, idempotency.
- `CarrierResilienceModule`: retry, per-carrier circuit breaker, timeout, fallback.
- `CarrierMetricsModule`: delivery success/time và hiệu suất carrier.

**Database owner**: Fulfillment DB. Inventory reservation/ledger là dữ liệu có thẩm quyền, không phải Catalog hoặc Commerce.

### 3.7 Notification Service

**Module**

- `EventConsumerModule`: subscribe các event business được hỗ trợ.
- `EventLogsModule`: tự động ghi log khi event được publish/consume theo contract; lưu payload an toàn, truy vấn/filter/sort/detail.
- `NotificationsModule`: event-to-notification rules, notification history/status.
- `NotificationPreferencesModule`: cấu hình loại notification/channel; không cho tắt transactional order/payment notifications.
- `EmailChannelModule`, `PushChannelModule`, `SmsChannelModule`: email/push bắt buộc MVP; SMS feature-flag mặc định tắt.
- `DeliveryRetryModule`: transient vs permanent failures, retry limit, DLQ, trạng thái cuối.
- `BrokerHealthModule`: periodic health check, retry, failure/recovery events, degrade mode.
- `SystemHealthModule`: health endpoint cho app/dependencies.

**Database owner**: Notification/Event Log DB. Notification failure không được làm hỏng order/auction critical transaction.

### 3.8 Reporting Service

**Module**

- `AdminReportsModule`: tổng hợp GMV, doanh thu đơn đã thanh toán, đơn theo trạng thái, tỷ lệ thanh toán thành công/thất bại, hoàn tiền, người dùng mới/hoạt động, sản phẩm active, kết quả auction, tỷ lệ giao hàng thành công và hiệu suất carrier.
- `ReportProjectionModule`: consume domain events và cập nhật read models trong Reporting DB; eventual consistency được phép.
- `ReportExportModule`: xuất CSV theo filter và giới hạn thời gian; audit người xuất và số bản ghi.
- `ReportAccessModule`: chỉ Admin có `REPORT.VIEW`; dữ liệu người dùng được tổng hợp/mask.

**Database owner**: Reporting DB. Service chỉ đọc events/projections do chính nó sở hữu, không query database của service nghiệp vụ.

### 3.9 Cross-cutting libraries

`libs/` có thể chứa code kỹ thuật chung nhưng tránh đặt business entities dùng chung gây coupling:

- `common-http`: response/error format, pagination, request context.
- `common-auth`: JWT verification helpers, permission metadata, `@CurrentUser()`.
- `common-config`: typed configuration schema và validation.
- `common-events`: versioned event envelope/contracts, không chia sẻ database models.
- `common-observability`: logger, metrics, tracing.
- `common-idempotency`: helpers cho idempotency record nếu hợp với mỗi DB/service.
- `common-testing`: test factories, contract fixtures.

Không dùng `common` để chia sẻ ORM model/tables giữa services.

---

## 4. Cấu trúc repository đề xuất

```text
nexus-backend/
├─ apps/
│  ├─ api-gateway/
│  ├─ user-service/
│  ├─ catalog-service/
│  ├─ commerce-service/
│  ├─ auction-service/
│  ├─ fulfillment-service/
│  ├─ notification-service/
│  └─ reporting-service/
├─ libs/
│  ├─ common-http/
│  ├─ common-auth/
│  ├─ common-config/
│  ├─ common-events/
│  ├─ common-observability/
│  └─ common-testing/
├─ infra/
│  ├─ docker/
│  ├─ compose/
│  ├─ migrations/
│  └─ monitoring/
├─ docs/
│  ├─ architecture/
│  ├─ adr/
│  ├─ api-contracts/
│  └─ event-contracts/
├─ scripts/
├─ .env.example
├─ docker-compose.yml
├─ package.json
└─ README.md
```

Mỗi app có cấu trúc domain-oriented:

```text
src/
├─ main.ts
├─ app.module.ts
├─ config/
├─ modules/
│  └─ <domain>/
│     ├─ <domain>.module.ts
│     ├─ <domain>.controller.ts        # HTTP entry points
│     ├─ <domain>.service.ts           # use-case orchestration
│     ├─ application/                  # commands/use cases
│     ├─ domain/                       # entities, rules, state transitions
│     ├─ infrastructure/               # ORM repository, provider adapter
│     ├─ dto/                           # request/response DTO
│     └─ tests/
├─ messaging/
├─ health/
└─ observability/
```

Không bắt buộc phải tạo toàn bộ thư mục nhỏ ngay từ ngày đầu, nhưng phải giữ ranh giới domain/repository/adapter rõ ràng.

---

## 5. Thiết kế dữ liệu (logical data model)

Các entity dưới đây là logical model triển khai; service chỉ quản lý entity thuộc database của mình. Mọi field bắt buộc được validate qua DTO/domain rules và migration tương ứng. `id` nên là UUID/ULID hoặc loại định danh thống nhất; các bảng có `createdAt`, `updatedAt` phù hợp. Lưu timestamp theo UTC; hiển thị theo timezone cấu hình.

### 5.1 Identity DB

| Entity | Field chính / quan hệ | Ghi chú |
|---|---|---|
| `users` | `id`, `email`, `phone`, `fullName`, `identityNumberEncrypted`, `gender`, `address`, `dateOfBirth`, `passwordHash`, `status`, `deletedAt`, `createdAt`, `updatedAt` | Email/phone uniqueness policy được áp dụng thống nhất theo baseline triển khai; SRS yêu cầu email/phone/identity number và soft delete mặc định. Không trả password hash ra API. Mask/encrypt identity number. |
| `roles` | `id`, `name`, `code`, `description`, `isSystem`, `deletedAt` | `code` unique; role system mặc định không cho xóa nếu vẫn được dùng. |
| `privileges` | `id`, `code`, `description` | Danh mục permission như `PRODUCT.CREATE`. |
| `role_privileges` | `roleId`, `privilegeId` | Unique composite; role có default `READ_ONLY` privileges theo config. |
| `user_roles` | `userId`, `roleId`, `assignedBy`, `assignedAt` | Một user có thể có nhiều role; effective privileges là union. Role `USER` là role mặc định có quyền buyer cơ bản; seller/admin/support được gán role bổ sung. |
| `refresh_tokens` | `id`, `userId`, `tokenHash`, `expiresAt`, `revokedAt`, `rotatedFromId`, `deviceInfo` | Lưu hash refresh token, không lưu token thô; revoke khi logout/password reset. |
| `login_attempts` | `id`, `emailOrUserKeyHash`, `ipHash`, `success`, `occurredAt` | Sau 5 lần thất bại trong cửa sổ 15 phút, khóa đăng nhập 15 phút; đăng nhập thành công xóa bộ đếm liên tiếp. Giá trị 15 phút được cấu hình mở rộng. |
| `password_reset_tokens` | `id`, `userId`, `tokenHash`, `expiresAt`, `usedAt` | Token dùng một lần, TTL 15 phút; response forgot-password không tiết lộ email có tồn tại; reset revoke all refresh sessions. |
| `ratings` | `id`, `transactionType`, `transactionId`, `raterId`, `rateeId`, `score`, `comment`, `status`, `submittedAt`, `disputeId?` | Một rating mỗi party/mỗi transaction; unique `(transactionType, transactionId, raterId)`; không tự rating mình. |
| `reputation_snapshots` | `userId`, `score`, `trustLevel`, `calculatedAt`, `version` | Score được giới hạn 0–100; baseline mới 50; rating, successful/failed transactions, penalties và admin adjustments được tính từ ledger; có thể rebuild. |
| `reputation_ledger` | `id`, `userId`, `sourceType`, `sourceId`, `delta`, `reason`, `createdBy`, `createdAt` | Append-only record rating/outcome/penalty/admin adjustment. |
| `transaction_reputation_summaries` | `userId`, aggregate counts, outcomes, auction wins/failures, `updatedAt` | Không expose full transaction details công khai. |
| `penalties` | `id`, `userId`, `type`, `severity`, `scoreImpact`, `reason`, `sourceType`, `sourceId`, `restrictedActionsJson`, `startsAt`, `endsAt`, `status`, `createdBy` | Penalty tác động điểm ngay khi ACTIVE; restriction áp dụng theo action list, tự hết hiệu lực theo `endsAt`; timeout thanh toán auction trừ 10 điểm. |
| `reputation_dispute_links` | `id`, `ratingId`, `supportCaseId`, `status`, `resolution`, `resolvedBy`, `resolvedAt` | Rating bị tranh chấp được đánh dấu DISPUTED và tạm loại khỏi public aggregate cho tới khi case RESOLVED; outcome quyết định restore, exclude hoặc điều chỉnh score. |
| `audit_logs` | `id`, `actorId`, `action`, `resourceType`, `resourceId`, `beforeMasked`, `afterMasked`, `traceId`, `ip`, `createdAt` | Append-only; không lưu secret/PII thô; bất biến theo quyền DB/storage. |
| `system_configs` | `key`, `valueJson`, `updatedBy`, `updatedAt`, `version` | Config có typed schema/allow-list, lịch sử cập nhật; secret không lưu plain text. Mỗi config update tăng version và phát `SystemConfigUpdated`. |
| `support_cases` | `id`, `caseNumber`, `createdBy`, `subject`, `description`, `caseType`, `status`, `priority`, `assignedTo`, `relatedOrderId?`, `relatedAuctionId?`, `relatedRatingId?`, `resolution?`, timestamps | Case workflow OPEN → IN_REVIEW → WAITING_FOR_USER/WAITING_FOR_EXTERNAL → RESOLVED → CLOSED; Support Staff xử lý, Admin có quyền override. |
| `support_case_messages` | `id`, `caseId`, `authorId`, `body`, `visibility`, `createdAt` | Trao đổi nối tiếp; message không chỉnh sửa sau khi gửi, phần đính kèm lưu object storage. |
| `support_case_attachments` | `id`, `caseId`, `messageId`, `storageKey`, `mimeType`, `sizeBytes`, `checksum`, `uploadedBy`, `createdAt` | Allow-list file type, giới hạn kích thước, malware scan; signed URLs có thời hạn. |

### 5.2 Catalog DB

| Entity | Field chính / quan hệ | Ghi chú |
|---|---|---|
| `products` | `id`, `sellerId`, `name`, `description`, `status`, `categoryId`, attributes, `createdAt`, `updatedAt`, `deletedAt` | `sellerId` là external ID, không FK xuyên DB. Status config: DRAFT/ACTIVE/INACTIVE. |
| `product_images` | `id`, `productId`, `url`, `sortOrder`, `altText` | Check số ảnh theo `MAX_PRODUCT_IMAGES` (mặc định 5). |
| `categories` | `id`, `name`, `slug`, `description`, `parentId`, `level`, `status`, `createdAt`, `updatedAt`, `deletedAt` | `slug` unique; hierarchy sâu tối đa 3; không xóa category có product hoặc child category; parent changes phải chống tạo cycle. |
| `product_skus` | `id`, `productId`, `skuCode`, `attributesJson`, `priceAmount`, `currency`, `weightGrams`, `lengthMm`, `widthMm`, `heightMm`, `status` | SKU là đơn vị giá/tồn kho; giá và kích thước có đơn vị chuẩn; tiền dùng Decimal + ISO 4217. |
| `catalog_search_documents` | product fields, category, cached popularity, active-auction hint | Read model có thể rebuild; không phải nguồn dữ liệu chuẩn. |
| `product_reviews` | `id`, `productId`, `skuId`, `reviewerId`, `orderId`, `orderItemId`, `score`, `comment`, `status`, `moderatedBy?`, `createdAt`, `updatedAt` | Chỉ buyer đã mua và order hoàn thành; unique `(reviewerId, orderItemId)`; score 1–5; trạng thái PUBLISHED/HIDDEN/REMOVED; aggregate tách riêng seller reputation. |

### 5.3 Commerce DB

| Entity | Field chính / quan hệ | Ghi chú |
|---|---|---|
| `carts` | `id`, `userId?`, `guestTokenHash?`, `status`, `expiresAt`, `currency`, timestamps | Max 1 active cart/user; guest cart được cấu hình bật; guest token phải opaque, khó đoán. |
| `cart_items` | `id`, `cartId`, `productId`, `skuId`, `sellerId`, `quantity`, `lastSeenUnitPrice`, timestamps | Product/SKU IDs external; kiểm tra lại trạng thái/giá khi checkout. |
| `checkout_sessions` | `id`, `cartId`, `userId`, address snapshot, paymentMethod, totals snapshot, `status`, `expiresAt`, `idempotencyKey` | `CHECKOUT_TIMEOUT_MINUTES=15`; snapshot phải bất biến với checkout attempt. |
| `orders` | `id`, `orderNumber`, `sourceType` (CHECKOUT/AUCTION), `sourceReference`, `buyerId`, `sellerIds`, totals, currency, `status`, timestamps | Unique `orderNumber`; unique source key để auction settlement không tạo order hai lần. |
| `order_items` | `id`, `orderId`, product/SKU IDs, `productSnapshotJson`, sellerId, qty, unit price, discount/tax allocation, line total | Snapshot không đổi nếu catalog thay giá/tên sau khi đặt hàng. |
| `order_status_history` | `id`, `orderId`, `fromStatus`, `toStatus`, `reason`, `actorId/system`, `createdAt` | Mọi transition phải qua state machine. |
| `payments` | `id`, `orderId`, `provider`, `providerPaymentId`, `amount`, `currency`, `status`, `attemptNo`, `idempotencyKey`, masked metadata, timestamps | Không lưu PAN/CVV; không mark order PAID chỉ dựa vào frontend redirect. |
| `payment_callbacks` | `id`, `provider`, `providerEventId`, `payloadHash`, `receivedAt`, `processedAt`, `status` | Unique `(provider, providerEventId)` hoặc provider-defined dedupe key. Payload phải lọc PII. |
| `refunds` | `id`, `orderId`, `paymentId`, `providerRefundId`, `amount`, `reason`, `status`, `idempotencyKey`, timestamps | Một request retry không được tạo refund trùng. |
| `invoices` | `id`, `orderId`, `documentNumber`, `documentType`, `storageRef`, `status`, `generatedAt` | PDF invoice/receipt được render async, lưu object storage, ký URL có thời hạn; event `InvoiceGenerated` thông báo Notification Service. |
| `idempotency_records` | `id`, `scope`, `key`, `requestHash`, `status`, `responseRef/body`, `expiresAt`, timestamps | Unique `(scope,key)`; reject cùng key nhưng khác request hash. |
| `promotions` | `id`, `name`, `description`, `type`, `scopeType`, `scopeIdsJson`, `discountValue`, `maxDiscountAmount?`, `minSubtotal`, `currency`, `startsAt`, `endsAt`, `usageLimit`, `perUserLimit`, `stackable=false`, `status`, `createdBy` | Type PERCENTAGE/FIXED; scope PLATFORM/SELLER/PRODUCT/CATEGORY; admin duyệt/kích hoạt. |
| `discount_codes` | `id`, `promotionId`, `codeNormalized`, `status`, `usageLimit`, `perUserLimit`, `createdAt` | Code unique, case-insensitive; chỉ dùng khi promotion ACTIVE và trong validity window. |
| `promotion_redemptions` | `id`, `promotionId`, `discountCodeId?`, `userId`, `orderId`, `discountAmount`, `status`, `reservedAt`, `committedAt`, `releasedAt` | Reserve lúc checkout; commit khi payment thành công; release khi checkout timeout/order cancellation/payment failure cuối cùng. |

### 5.4 Auction DB

| Entity | Field chính / quan hệ | Ghi chú |
|---|---|---|
| `auctions` | `id`, `productId`, `sellerId`, `startingPrice`, `currentPrice`, `bidIncrement`, `startsAt`, `endsAt`, `status`, `visibility`, `version`, `winnerId?`, `finalPrice?`, `settledAt?`, timestamps | Product/seller IDs là external IDs; unique constraint/transaction bảo đảm tối đa một active auction/product. |
| `auction_access` | `id`, `auctionId`, `subjectType`, `subjectId`, `grantedBy`, `createdAt`, `revokedAt?` | Subject type USER/GROUP; restricted auction chỉ hiển thị và nhận bid từ seller, Admin hoặc subject được cấp quyền. |
| `bids` | `id`, `auctionId`, `bidderId`, `amount`, `status`, `placedAt`, `requestId` | Lưu lịch sử; index `(auctionId, amount DESC, placedAt ASC)`; unique request idempotency. |
| `auction_outbox` | event envelope, aggregateId, sequence/version, status, retries | Ghi cùng transaction với auction/bid. |
| `auction_settlements` | `id`, `auctionId`, `winnerId?`, `finalPrice?`, `result`, `commerceOrderRef?`, `paymentDeadlineAt?`, `status`, timestamps | Unique `auctionId`; bảo đảm settlement logic once. |
| `auction_jobs` | `id`, `auctionId`, `jobType`, `dueAt`, `status`, `attempts` | Persistent scheduling; unique job per auction/type/version. |

### 5.5 Fulfillment DB

| Entity | Field chính / quan hệ | Ghi chú |
|---|---|---|
| `warehouses` | `id`, `code`, name, address, contact, `status`, `isDefault` | `DEFAULT_WAREHOUSE_ID=WH_001`; warehouse records cần seed/config xác thực. |
| `inventory_balances` | `id`, `skuId`, `warehouseId`, `totalQty`, `availableQty`, `reservedQty`, `unavailableQty`, `version`, `updatedAt` | Unique `(skuId, warehouseId)`; không số âm; invariant `totalQty = availableQty + reservedQty + unavailableQty`. Mọi chuyển trạng thái cập nhật atomically. |
| `inventory_reservations` | `id`, `referenceType`, `referenceId`, `skuId`, `warehouseId`, `quantity`, `status`, `expiresAt`, `idempotencyKey`, timestamps | Unique idempotency/reference policy để retries không reserve lặp. |
| `inventory_movements` | `id`, `skuId`, `warehouseId`, `movementType`, `quantity`, `referenceType`, `referenceId`, `beforeJson`, `afterJson`, `createdBy`, `createdAt` | Ledger append-only; không UPDATE/DELETE thông thường. |
| `stock_allocations` | `id`, `orderId`, `orderItemRef`, `skuId`, `warehouseId`, `quantity`, `status` | Giới hạn số warehouse/order; multi-warehouse flag mặc định false. |
| `pick_tasks` | `id`, `orderId`, `warehouseId`, `reservationIds`, `status`, `pickedAt`, `pickedBy` | Reserved → picked transition idempotent. |
| `shipments` | `id`, `orderId`, `warehouseId`, `carrier`, `serviceType`, `shippingFee`, `trackingNumber`, `status`, address snapshot, timestamps | Shipment entity chuẩn hóa, tách khỏi carrier-specific payload. |
| `shipment_events` | `id`, `shipmentId`, carrier event ID, external status, internal status, occurredAt, receivedAt, payload hash | Dedupe callback/poll events. |
| `shipping_quotes` | `id`, `requestHash`, optionsJson, `expiresAt`, `createdAt` | Quote có TTL; checkout phải revalidate nếu hết hạn. |
| `carrier_metrics` | carrier, successful deliveries, failed deliveries, delivery-time aggregates, time window | Data aggregation, không block shipment process. |

### 5.6 Notification & Event Log DB

| Entity | Field chính / quan hệ | Ghi chú |
|---|---|---|
| `event_logs` | `id`, `eventId`, `eventType`, `eventVersion`, `action`, `message`, `operatorId?`, `aggregateType`, `aggregateId`, `traceId`, `occurredAt`, `receivedAt`, `payloadMasked` | Tự ghi khi nhận event; default newest first; log detail chỉ nếu tồn tại/chưa deleted. |
| `notifications` | `id`, `userId`, `eventId`, `type`, `title`, `content`, `channels`, `status`, `createdAt`, `sentAt` | Một event có thể tạo nhiều notification/channel. |
| `notification_deliveries` | `id`, `notificationId`, `channel`, `providerMessageId`, `status`, `attemptCount`, `nextAttemptAt`, `lastErrorCode`, `sentAt` | Track từng channel separately; không log secret. |
| `notification_preferences` | `userId`, `notificationType`, `channel`, `enabled`, timestamps | Mandatory transactional notification không thể bị disable. |
| `processed_events` | `consumerName`, `eventId`, `processedAt`, `status` | Unique `(consumerName,eventId)` để consumer idempotent. |
| `broker_health_history` | broker, status, checkedAt, errorClass, recoveredAt | Record failure/recovery event. |

### 5.7 Reporting DB

| Entity | Field chính / quan hệ | Ghi chú |
|---|---|---|
| `report_projection_offsets` | `consumerName`, `partitionKey`, `lastEventId`, `lastOccurredAt`, `updatedAt` | Theo dõi tiến độ consumer để replay/rebuild an toàn. |
| `report_daily_metrics` | `metricDate`, `metricName`, `dimensionsJson`, `value`, `currency?`, `updatedAt` | KPI tổng hợp: orders, GMV/paid amount, refunds, payment failures, new users, active products, auctions, bids, delivery success. |
| `report_export_jobs` | `id`, `requestedBy`, `reportType`, `filtersJson`, `status`, `storageRef`, `rowCount`, `createdAt`, `completedAt`, `errorCode?` | CSV export async; access-controlled, time-limited download link và audit. |

### 5.8 Quan hệ liên-service

Cross-service IDs là external identifiers; không tạo FK SQL xuyên database. Dùng API hoặc events để xác minh.

```mermaid
erDiagram
    USER ||--o{ USER_ROLE : assigned
    ROLE ||--o{ USER_ROLE : has
    ROLE ||--o{ ROLE_PRIVILEGE : includes
    PRODUCT ||--o{ PRODUCT_SKU : has
    CATEGORY ||--o{ PRODUCT : classifies
    CART ||--o{ CART_ITEM : contains
    ORDER ||--o{ ORDER_ITEM : contains
    ORDER ||--o{ PAYMENT : paid_by
    ORDER ||--o{ REFUND : refunded_by
    AUCTION ||--o{ BID : receives
    AUCTION ||--o| AUCTION_SETTLEMENT : settles
    SKU ||--o{ INVENTORY_BALANCE : stocked_in
    WAREHOUSE ||--o{ INVENTORY_BALANCE : stores
    INVENTORY_RESERVATION }o--|| SKU : reserves
    ORDER ||--o{ SHIPMENT : fulfilled_by
    SHIPMENT ||--o{ SHIPMENT_EVENT : tracks
    USER ||--o{ NOTIFICATION : receives
```

*ERD là logical view; các entity ở hai phía service boundary không có FK vật lý chéo DB.*

---

## 6. API convention chung

### 6.1 Endpoint, versioning và headers

- Prefix: `/api/v1`; mọi API nghiệp vụ cần versioning theo SRS.
- JSON UTF-8; timestamps ISO-8601 UTC.
- Auth: `Authorization: Bearer <access-token>` cho endpoint cần login.
- Critical `POST`: nhận `Idempotency-Key` hoặc request ID theo contract; response có `requestId`/`traceId`.
- Pagination: `page`, `limit` hoặc cursor; giới hạn `limit` tối đa để tránh query không kiểm soát.
- Filtering: query parameter allow-list; sorting chỉ theo field allow-list, không đưa raw SQL/order clause từ client vào DB.
- API response nên thống nhất:

```json
{
  "data": {},
  "meta": { "requestId": "..." },
  "error": null
}
```

Response lỗi:

```json
{
  "data": null,
  "meta": { "requestId": "..." },
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Request validation failed",
    "details": [{ "field": "email", "code": "INVALID_FORMAT" }]
  }
}
```

Đây là format API thống nhất cho toàn bộ backend trong baseline triển khai.

### 6.2 Status code chuẩn

- `200 OK`: đọc/hoàn tất thao tác đồng bộ.
- `201 Created`: resource mới.
- `202 Accepted`: tác vụ async đã nhận, chưa hoàn thành (carrier, refund, invoice, event-based command).
- `204 No Content`: xóa hoặc action không trả body khi phù hợp.
- `400 Bad Request`: DTO/business input sai.
- `401 Unauthorized`: chưa xác thực/token hết hạn/không hợp lệ.
- `403 Forbidden`: đã đăng nhập nhưng không đủ privilege/không có quyền với resource.
- `404 Not Found`: resource không tồn tại/đã soft-delete; cân nhắc trả 404 để tránh enumeration.
- `409 Conflict`: state transition conflict, version conflict, bid thấp, idempotency conflict, duplicate active auction.
- `422 Unprocessable Entity`: optional nếu team phân biệt rõ business-rule violations; dùng nhất quán.
- `429 Too Many Requests`: rate limit/login throttling.
- `502/503/504`: upstream unavailable/timeout; response không leak provider secrets.

---

## 7. Danh mục REST API theo bounded context

Danh mục bên dưới là contract REST baseline. Mỗi service phải công bố OpenAPI, request/response DTO, error codes và ví dụ payload tương ứng.

### 7.1 Authentication, profile, user, role, reputation

| Method | Endpoint | Chức năng / quyền dự kiến |
|--------|----------|---------------------------|
| `POST` | `/api/v1/auth/register` | Đăng ký; validate email/phone/full name/identity number/gender/address/DOB/password; config `ALLOW_SELF_REGISTRATION`; role mặc định theo config. |
| `POST` | `/api/v1/auth/login` | Đăng nhập username/email theo policy đã chốt + password; rate limit và failed attempts. |
| `POST` | `/api/v1/auth/refresh` | Đổi refresh token lấy access token mới; rotation/reuse detection. |
| `POST` | `/api/v1/auth/logout` | Revoke phiên/refresh token; yêu cầu phiên hợp lệ. |
| `POST` | `/api/v1/auth/forgot-password` | Bắt đầu reset bằng email; response không tiết lộ email tồn tại. |
| `POST` | `/api/v1/auth/reset-password` | Xác thực reset token và đặt password mới; audit event. |
| `GET`  | `/api/v1/me` | Xem profile của mình (`PROFILE.VIEW`). |
| `PATCH`| `/api/v1/me` | Sửa full name/DOB/gender/address/email; validate unique email (`PROFILE.UPDATE`). |
| `PATCH`| `/api/v1/me/password` | Đổi password; không cho password mới giống hiện tại; `PROFILE.CHANGE_PASSWORD`. |
| `GET`  | `/api/v1/admin/users` | Search/filter/sort/paginate, default sort full name; `USER.LIST`. |
| `POST` | `/api/v1/admin/users` | Admin tạo user; `USER.CREATE`. Khác với self-registration. |
| `GET`  | `/api/v1/admin/users/:id` | View detail nếu account tồn tại/chưa deleted; `USER.VIEW`. |
| `PATCH`| `/api/v1/admin/users/:id` | Admin/support update được quyền; audit changed fields; `USER.UPDATE`. |
| `DELETE` | `/api/v1/admin/users/:id` | Soft-delete theo config; chặn delete lặp/không tồn tại; `USER.DELETE`. |
| `PATCH`| `/api/v1/admin/users/:id/password` | Admin đổi password người dùng (`USER.CHANGE_PASSWORD`); không trả password. |
| `PUT`  | `/api/v1/admin/users/:id/roles` | Gán/cập nhật roles; phát `UserRoleAssigned`; xác định rule bảo vệ tài khoản admin cuối cùng. |
| `GET`  | `/api/v1/admin/roles` | Search/filter/sort; default role name; `ROLE.LIST`. |
| `POST` | `/api/v1/admin/roles` | Tạo role với name/code/description/privileges hoặc READ_ONLY default; `ROLE.CREATE`. |
| `GET`  | `/api/v1/admin/roles/:id` | Chi tiết role và privileges (`ROLE.VIEW`). |
| `PATCH`| `/api/v1/admin/roles/:id` | Đổi name/description/privileges, audit field changes (`ROLE.UPDATE`). |
| `DELETE` | `/api/v1/admin/roles/:id` | Xóa role nếu tồn tại và không vi phạm reference/system-role rules (`ROLE.DELETE`). |
| `GET`  | `/api/v1/admin/privileges` | Trả catalog privilege để xây role configuration (API đề xuất hỗ trợ `ROLE.*`). |
| `GET`  | `/api/v1/users/:id/reputation` | Public summary với thông tin high-level; `REPUTATION.VIEW`. |
| `GET`  | `/api/v1/admin/users/:id/reputation` | Detailed ratings/penalties/calculation data (`USER.REPUTATION.VIEW`). |
| `POST` | `/api/v1/transactions/:transactionType/:transactionId/ratings` | Buyer/seller đánh giá đối tác sau completed order/successful auction; `REPUTATION.RATE`. |
| `GET`  | `/api/v1/users/:id/ratings` | Rating summary/history theo visibility policy. |
| `GET`  | `/api/v1/admin/users/:id/penalties` | View penalty history (`REPUTATION.PENALTY.VIEW`). |
| `POST` | `/api/v1/admin/users/:id/penalties` | Apply penalty/reputation impact (`REPUTATION.PENALTY.APPLY`). |
| `POST` | `/api/v1/admin/users/:id/reputation-adjustments` | Admin adjustment, lý do bắt buộc/audit (`USER.REPUTATION.ADJUST`). |
| `GET`  | `/api/v1/admin/audit-logs` | Chỉ admin xem immutable audit logs (`AUDIT_LOG.VIEW`). |

**Business validations**

- Rating chỉ sau completed order hoặc auction kết thúc thành công; mỗi bên tối đa một rating/transaction; không tự rating.
- Trust level được tính theo thresholds cấu hình; min reputation to bid/sell được enforce tại use case, không chỉ ẩn button phía frontend.
- Penalty timeout đấu giá mặc định ảnh hưởng 10 điểm theo `PAYMENT_TIMEOUT_PENALTY_SCORE`; score algorithm tổng thể và trust thresholds vẫn cần định nghĩa chi tiết.

### 7.2 System config, event logs, health

| Method | Endpoint | Chức năng / quyền |
|--------|----------|-------------------|
| `GET`  | `/api/v1/admin/system/configs` | Xem cấu hình không-secret (`SYSTEM.CONFIG.VIEW`). |
| `PATCH`| `/api/v1/admin/system/configs/:key` | Update key trong allow-list, type-check, audit/version (`SYSTEM.CONFIG.UPDATE`). |
| `GET`  | `/api/v1/admin/event-logs` | Search/filter/sort newest first; `EVENT_LOG.VIEW`. |
| `GET`  | `/api/v1/admin/event-logs/:id` | Chi tiết log nếu còn khả dụng (`EVENT_LOG.VIEW_DETAIL`). |
| `GET`  | `/api/v1/admin/system/health` | Dependency/system health (`SYSTEM.HEALTH.VIEW`). |
| `GET`  | `/health/live` | Liveness cho orchestrator; không cần quyền quản trị. |
| `GET`  | `/health/ready` | Readiness, DB/broker dependency theo chính sách đã định nghĩa. |
| `GET`  | `/metrics` | Metrics endpoint chỉ expose trong network/monitoring có bảo vệ. |

Event log records được tạo tự động từ event consumer, không phải endpoint để client tạo log tùy ý.

### 7.3 Notification

| Method | Endpoint | Chức năng / quyền |
|--------|----------|-------------------|
| `GET`  | `/api/v1/me/notifications` | History của chính user (`NOTIFICATION.VIEW`). |
| `GET`  | `/api/v1/me/notifications/:id` | Chi tiết notification cá nhân (API đề xuất). |
| `GET`  | `/api/v1/me/notification-preferences` | Xem preference. |
| `PUT`  | `/api/v1/me/notification-preferences` | Bật/tắt từng notification type/channel (`NOTIFICATION.MANAGE_PREFERENCE`); chặn tắt transactional order/payment. |
| `POST` | Internal event | Tạo notification từ supported business event; không expose public endpoint tạo notification tùy ý. |

### 7.4 Support cases, disputes và reporting

| Method | Endpoint | Chức năng / quyền |
|---|---|---|
| `POST` | `/api/v1/support/cases` | Buyer/Seller tạo inquiry/complaint/dispute, link order/auction/rating tùy loại case. |
| `GET`  | `/api/v1/me/support/cases` | Người tạo xem case của mình và status/messages. |
| `GET`  | `/api/v1/me/support/cases/:id` | Detail, chỉ người tạo/participant hoặc Support/Admin. |
| `POST` | `/api/v1/me/support/cases/:id/messages` | Gửi message/bằng chứng mới cho case đang mở. |
| `GET`  | `/api/v1/support/cases` | Support Staff/Admin tìm/lọc/sort case, mặc định mới nhất/ưu tiên cao trước. |
| `PATCH`| `/api/v1/support/cases/:id/assignment` | Support Staff/Admin gán người xử lý. |
| `PATCH`| `/api/v1/support/cases/:id/status` | Chuyển trạng thái kèm reason; Admin có override. |
| `POST` | `/api/v1/support/cases/:id/messages` | Support Staff trả lời người dùng; mọi nội dung được audit. |
| `POST` | `/api/v1/support/cases/:id/resolve` | Resolution bắt buộc; cập nhật link dispute và trigger reputation recalculation/refund workflow nếu được phép. |
| `GET`  | `/api/v1/admin/reports/overview` | KPI tổng hợp orders, paid amount, refunds, active users, products, auctions, deliveries. `REPORT.VIEW`. |
| `GET`  | `/api/v1/admin/reports/orders` | Lọc theo thời gian/status/seller; dữ liệu từ Reporting DB. |
| `GET`  | `/api/v1/admin/reports/payments` | Thành công/thất bại/pending/refund/reconciliation. |
| `GET`  | `/api/v1/admin/reports/auctions` | Auctions, bids, wins, failed auctions, payment timeout. |
| `GET`  | `/api/v1/admin/reports/fulfillment` | Carrier delivery success/time, returns, shipment failures. |
| `GET`  | `/api/v1/admin/reports/export` | CSV export có date range, row limit và audit. |

### 7.5 Products, categories, search/discovery

| Method | Endpoint | Chức năng / quyền |
|---|---|---|
| `POST` | `/api/v1/products` | Tạo product, initial status DRAFT, seller/admin authorization (`PRODUCT.CREATE`). |
| `GET`  | `/api/v1/products` | List/search/filter/sort/paginate (`PRODUCT.LIST`). |
| `GET`  | `/api/v1/products/:id` | Product detail nếu available (`PRODUCT.VIEW`). |
| `PATCH`| `/api/v1/products/:id` | Update product, owner/admin checks (`PRODUCT.UPDATE`). |
| `DELETE` | `/api/v1/products/:id` | Delete/soft-delete nếu eligible; chặn khi linked orders theo config (`PRODUCT.DELETE`). |
| `PATCH`| `/api/v1/products/:id/status` | Activate/deactivate/draft transition; phát `ProductStatusChanged`. |
| `POST` | `/api/v1/products/:id/images` | Attach image, validate count ≤ configured maximum. |
| `DELETE` | `/api/v1/products/:id/images/:imageId` | Remove image nếu hợp lệ. |
| `GET`  | `/api/v1/categories` | Tree/list, default sort theo `CATEGORY_DEFAULT_SORT` (NAME_ASC). |
| `POST` | `/api/v1/categories` | Admin create (`CATEGORY.CREATE`), validate hierarchy. |
| `GET`  | `/api/v1/categories/:id` | Detail (`CATEGORY.VIEW`). |
| `PATCH`| `/api/v1/categories/:id` | Admin update (`CATEGORY.UPDATE`). |
| `DELETE` | `/api/v1/categories/:id` | Delete nếu no product/children conflict; config allow delete with product default false. |
| `GET`  | `/api/v1/search/products` | Search by name/category/price etc. (`PRODUCT.SEARCH`). |
| `GET`  | `/api/v1/discovery/products` | Browse/rank by popularity or auction timing. |
| `GET`  | `/api/v1/products/:id/reviews` | Public published reviews, pagination/sort newest/highest/lowest. |
| `POST` | `/api/v1/products/:id/reviews` | Buyer tạo verified-purchase review; order item phải COMPLETED, một review/order item. |
| `PATCH`| `/api/v1/me/product-reviews/:id` | Reviewer sửa comment/score trong 7 ngày nếu review không bị xử lý dispute/moderation. |
| `DELETE` | `/api/v1/me/product-reviews/:id` | Reviewer yêu cầu gỡ review; giữ record audit và chuyển REMOVED. |
| `POST` | `/api/v1/admin/products/:productId/reviews/:reviewId/moderation` | Admin hide/restore/remove review kèm reason và audit. |

**Search filters triển khai**: `q`, `categoryId`, `minPrice`, `maxPrice`, `status` (admin/seller), `sellerId`, `sortBy`, `sortOrder`, `page`, `limit`. Public search chỉ cho các product trạng thái ACTIVE. Giá filter phải quy định currency/variant-price semantics.

### 7.6 Cart, checkout, payment, orders, refunds, invoices

| Method | Endpoint | Chức năng / quyền |
|---|---|---|
| `GET`  | `/api/v1/cart` | Get/create active cart; buyer hoặc guest theo config (`CART.VIEW`). |
| `POST` | `/api/v1/cart/items` | Add product/SKU, validate product active/quantity (`CART.CREATE`). |
| `PATCH`| `/api/v1/cart/items/:itemId` | Update quantity (`CART.UPDATE`). |
| `DELETE` | `/api/v1/cart/items/:itemId` | Remove item (`CART.REMOVE_ITEM`). |
| `POST` | `/api/v1/cart/merge` | Merge guest cart vào user cart khi login nếu config bật. |
| `POST` | `/api/v1/checkout` | Start checkout, validate cart, shipping address/method, final price (`CHECKOUT.START`); idempotency key. |
| `GET`  | `/api/v1/checkout/:id` | Xem checkout quote/expiry/final totals của chính user. |
| `POST` | `/api/v1/checkout/:id/confirm` | Confirm snapshot and request order creation (`ORDER.CREATE`); reserve stock/handle failures. |
| `POST` | `/api/v1/orders` | **Internal use case** tạo order idempotent từ checkout/valid auction settlement; không cho client truyền seller/order total tùy ý. |
| `GET`  | `/api/v1/orders` | Buyer order history; seller own relevant orders; admin/support all per privilege (`ORDER.LIST`). |
| `GET`  | `/api/v1/orders/:id` | Detail, items, pricing, current status/history (`ORDER.VIEW`) scoped by participant/admin/support. |
| `PATCH`| `/api/v1/admin/orders/:id/status` | Admin cập nhật status trong state transition allow-list, bắt buộc reason và audit (`ORDER.STATUS.MANAGE`). |
| `POST` | `/api/v1/orders/:id/cancel` | Cancel nếu eligible; admin/buyer/support theo privilege matrix (`ORDER.CANCEL`). |
| `POST` | `/api/v1/orders/:id/refunds` | Admin/support initiate/request refund (`ORDER.REFUND`); idempotent. |
| `GET`  | `/api/v1/orders/:id/refunds` | Refund state/status (API bổ trợ). |
| `POST` | `/api/v1/payments` | Create payment attempt cho order; idempotent. |
| `GET`  | `/api/v1/payments/:id` | Query status; authorized purchaser/admin/support policy. |
| `POST` | `/api/v1/payments/webhooks/:provider` | Provider callback, verify signature, dedupe, process success/failure/pending. Public reachable endpoint nhưng signature-validated. |
| `POST` | `/api/v1/admin/payments/:id/reconcile` | Manual reconciliation khi provider timeout/mismatch; **[DESIGN]** nên privilege/admin audit rõ. |
| `GET`  | `/api/v1/orders/:id/invoice` | Download/view invoice/receipt sau khi available. |
| `POST` | Internal event/command | Auction settlement gửi dữ liệu để Commerce tạo order; Auction không tự tạo order. |

**Promotions và discount codes:**

- `GET/POST /api/v1/admin/promotions`, `GET/PATCH/DELETE /api/v1/admin/promotions/:id` — Admin quản lý campaign.
- `GET/POST /api/v1/admin/discount-codes`, `PATCH/DELETE /api/v1/admin/discount-codes/:id` — Admin quản lý mã.
- `POST /api/v1/cart/discount-code` — validate và reserve mã cho cart/checkout; `DELETE /api/v1/cart/discount-code` — bỏ mã và release redemption reservation.
- Quy tắc cố định: không stack nhiều promotion trên một order; áp dụng promotion hợp lệ có mức lợi ích cao nhất; percentage discount làm tròn 2 chữ số tiền theo currency; minSubtotal tính sau item-level adjustments và trước shipping/tax; discount không được âm và không vượt subtotal eligible; code case-insensitive; redemption chỉ commit khi payment SUCCESS.

### 7.7 Auction và bidding

| Method | Endpoint | Chức năng / quyền |
|---|---|---|
| `POST` | `/api/v1/auctions` | Seller/admin tạo auction; validate product, seller reputation, thời lượng, active limit, không có auction active khác cho cùng product (`AUCTION.CREATE`). |
| `GET` | `/api/v1/auctions` | List/filter/status/visibility (`AUCTION.LIST`). |
| `GET` | `/api/v1/auctions/:id` | Detail theo public/restricted policy (`AUCTION.VIEW`). |
| `PATCH` | `/api/v1/auctions/:id` | Sửa start price/increment/duration trước khi bắt đầu (`AUCTION.UPDATE`). |
| `POST` | `/api/v1/auctions/:id/cancel` | Seller/admin cancel nếu đủ điều kiện (`AUCTION.CANCEL`). |
| `POST` | `/api/v1/admin/auctions/:id/cancel` | Admin force cancel (`AUCTION.ADMIN_CANCEL`). |
| `POST` | `/api/v1/auctions/:id/bids` | Place bid; reputation eligibility, current minimum, active state, atomic write (`AUCTION.BID`). |
| `GET` | `/api/v1/auctions/:id/bids` | Bid history theo visibility policy (`AUCTION.VIEW_BID_HISTORY`). |
| `GET` | `/api/v1/me/bids` | Danh sách bid của người dùng (API bổ trợ). |
| `GET` | `/api/v1/auctions/:id/result` | Result/winner/final price khi được phép public. |
| `GET` | `/api/v1/admin/auctions/:id/settlement` | Admin trace settlement/status theo chính sách quyền. |

Không có public API để client tự đặt `winner`, `finalPrice`, `settledAt` hoặc sửa `endsAt` ngoài rule anti-sniping. Auction start/end/settlement phải được scheduler/worker bền vững xử lý.

### 7.8 Inventory, warehouse, shipping

| Method | Endpoint | Chức năng / quyền |
|---|---|---|
| `GET` | `/api/v1/admin/warehouses` | Admin/support xem warehouse; warehouse data không mở public. |
| `POST` | `/api/v1/admin/warehouses` | Tạo kho (API đề xuất phục vụ Warehouse Management). |
| `PATCH` | `/api/v1/admin/warehouses/:id` | Cập nhật metadata/status. |
| `GET` | `/api/v1/inventory/skus/:skuId` | Tra tồn theo SKU/kho với access policy nội bộ/admin/seller. |
| `POST` | `/api/v1/admin/inventory/adjustments` | Inventory adjustment có lý do, actor, ledger movement. |
| `POST` | Internal API/event | Reserve inventory cho checkout/auction với SKU, warehouse, quantity, reference, expiry. |
| `POST` | Internal API/event | Release reservation; idempotent. |
| `POST` | Internal API/event | Commit reservation khi fulfillment/settlement state đạt điều kiện đã chốt. |
| `POST` | `/api/v1/shipping/quotes` | Nhận shipping quote (`SHIPPING.QUOTE`); carrier/service/ETA/fee. |
| `POST` | `/api/v1/admin/shipments` | Tạo shipment nếu order đã paid hoặc chính sách exception (`SHIPPING.CREATE_SHIPMENT`). |
| `GET` | `/api/v1/shipments/:id` | Shipment detail (`SHIPPING.VIEW_SHIPMENT`) participant/admin/support scope. |
| `PATCH` | `/api/v1/admin/shipments/:id/status` | Update trạng thái hợp lệ, audit (`SHIPPING.UPDATE_STATUS`). |
| `POST` | `/api/v1/admin/shipments/:id/manual-override` | Manual override có reason, before/after audit (`SHIPPING.MANUAL_OVERRIDE`). |
| `POST` | `/api/v1/shipping/carrier-callbacks/:carrier` | Carrier callback status; validate authenticity, map status, idempotent. |
| `POST` | Worker/job | Poll carrier tracking khi carrier không có callback hoặc fallback. |

Inventory API reservation nên là internal service contract, không expose trực tiếp cho buyer frontend.

---

## 8. State machine và luồng nghiệp vụ quan trọng

Các status dưới đây là enum triển khai thống nhất. Mọi thay đổi trạng thái chỉ đi qua domain/application use case và được ghi status history/audit.

### 8.1 User/account

- `ACTIVE` là trạng thái tài khoản dùng được; `SUSPENDED` chặn login và hành vi giao dịch; `DELETED` là soft-delete khi `USER_SOFT_DELETE=true`.
- Login identifier là email hoặc phone đã normalize. 5 lần thất bại trong 15 phút khóa account login 15 phút; response không phân biệt email/phone không tồn tại với password sai.
- Access token TTL 60 phút; session idle timeout 30 phút; refresh token rotation mỗi lần refresh. Logout revoke server-side session/refresh token, nên access token bị vô hiệu theo session check.
- Password policy `STANDARD`: dài 10–128 ký tự, có chữ và số, chặn password phổ biến/đã lộ, hash Argon2id. Change password xác minh password hiện tại, từ chối password mới trùng password cũ, revoke các refresh sessions khác.
- Forgot password phát token một lần TTL 15 phút qua email; response luôn generic; reset thành công revoke toàn bộ session, log audit và phát `UserPasswordReset`.

### 8.2 Product/category

- Product tạo mới là `DRAFT`; chỉ `ACTIVE` được public search, cart/checkout và tạo auction. Seller chỉ cập nhật/xóa product của mình; Admin có quyền quản trị toàn bộ. Product đã có order không được xóa khi `ALLOW_PRODUCT_DELETE_WITH_ORDER=false`.
- Status transitions chỉ hợp lệ `DRAFT → ACTIVE`, `ACTIVE → INACTIVE`, `INACTIVE → ACTIVE`; delete chuyển sang soft-deleted khi được phép. Mỗi thay đổi phát event tương ứng.
- SKU có giá, currency và dimensions/weight chuẩn; inventory authoritative chỉ có ở Fulfillment. Mọi thay đổi giá phát `ProductUpdated`, và checkout luôn revalidate.
- Category depth tối đa 3, slug unique, không cycle; không delete category đang có product hoặc child category. Default sort `NAME_ASC`.

### 8.3 Cart → checkout → payment → order

```mermaid
sequenceDiagram
    participant B as Buyer
    participant C as Commerce
    participant Cat as Catalog
    participant F as Fulfillment
    participant P as Payment Provider
    participant Q as Broker

    B->>C: POST /checkout + Idempotency-Key
    C->>Cat: Validate product/SKU/status/current price
    C->>F: Reserve stock (SKU, qty, expiry)
    F-->>C: Reservation result
    C->>C: Recalculate totals + persist checkout/order transactionally
    C-->>B: Checkout/order + final price
    B->>C: Initiate payment
    C->>P: Create payment request (provider idempotency key)
    P-->>C: Pending/provider reference
    P->>C: Signed webhook success/failure
    C->>C: Deduplicate callback; update payment/order atomically
    C->>Q: Outbox event OrderPaid/OrderPaymentFailed
    Q-->>F: Fulfillment updates reservation/creates shipment flow
    Q-->>C: Notification/reporting consumers as configured
```

Rules:

1. Checkout revalidates product status, quantities and price (`CHECKOUT_PRICE_REVALIDATION=true`).
2. Price/tax/discount/shipping breakdown is persisted as an immutable checkout/order snapshot. SKU price uses ISO 4217 currency; tax rules are selected by shipping destination and product category; discounts follow §16 promotion rules; rounding is to the currency minor unit.
3. Order/payment/callback/refund critical APIs support idempotency.
4. Never trust frontend “payment success”; webhook signature and provider-side status are verified.
5. Payment success and order paid status update in one local Commerce DB transaction; publish events via outbox after commit.
6. Failure does not mark order paid; release reservation according to retry/cancellation/timeout policy.
7. `PAYMENT_RETRY_LIMIT=3` and `PAYMENT_CALLBACK_TIMEOUT_MINUTES=10`; callback idempotency window default 60 minutes does not mean older duplicate callbacks may be blindly applied—provider event ID/status checks remain needed.
8. Cancellation after payment starts refund and exposes refund status; the process may be async.
9. Invoice/receipt generation emits a notification request only after generated document is available.

### 8.4 Auction lifecycle and bid

1. Create auction kiểm tra product ACTIVE/SKU tồn tại, `PRODUCT_AUCTION_ENABLED` và `FEATURE_AUCTION_ENABLED`, seller ACTIVE, reputation ≥50, dưới giới hạn 5 active auctions, duration 60 phút–168 giờ và không có active auction khác trên cùng product.
2. Với restricted auction, `auction_access` chứa user/group được mời; list/detail/bid history và bid endpoint đều áp dụng cùng access policy. Public bid history hiển thị bid amount/time và bidder alias, không công khai email/phone/full identity.
3. Auction transitions: `DRAFT → SCHEDULED → ACTIVE → ENDING → ENDED_WON/ENDED_NO_BIDS → SETTLED`; `CANCELLED` là terminal trước settlement. Persistent jobs kích hoạt start/end dù service restart.
4. Seller được hủy DRAFT/SCHEDULED hoặc ACTIVE chưa có bid. ACTIVE có bid chỉ Admin force-cancel; Admin được cancel mọi auction chưa SETTLED. Cancellation và end settlement khóa cùng aggregate; chỉ một transition thắng.
5. Bid validation kiểm tra user ACTIVE, không bị penalty hạn chế bidding, reputation ≥40 khi enforcement bật, auction ACTIVE, `now < endsAt`, không phải seller, đủ quyền restricted auction và bid amount đạt min rule.
6. Atomic bid algorithm: transaction khóa auction row hoặc compare-and-swap `version`; đọc current price/endsAt, kiểm tra bid, insert bid và update current bid/current price/version. Unique request ID/idempotency ngăn duplicate; conflict trả `409 BID_PRICE_CHANGED`.
7. Khi có highest bid mới, ghi `BidPlaced`; nếu trước đó có bidder khác đang dẫn đầu, ghi `Outbid` cho bidder cũ. Events được thêm vào outbox trong cùng transaction.
8. Anti-sniping mở rộng end time thêm 5 phút cho bid trong 5 phút cuối; tối đa 3 lần; không extension nếu settlement đã chuyển `ENDING`.
9. Redis chỉ cache auction reads/current hint; DB là nguồn sự thật. Sau restart, current price/highest bidder khôi phục từ auction/bid records.

### 8.5 Auction settlement → order/payment deadline

1. Persistent worker claim due auction bằng lock/lease và idempotency key; chuyển `ACTIVE → ENDING` để khóa mọi bid mới.
2. Chọn highest valid bid. Không có bid thì đánh dấu `ENDED_NO_BIDS`, phát `AuctionEnded` + `AuctionFailed`, release inventory reservation và finalize settlement không winner.
3. Có winner thì tạo duy nhất một settlement record (unique `auctionId`), chốt winner/final price/time, phát `AuctionEnded` + `AuctionWon`; phát settlement command tới Commerce qua outbox.
4. Commerce tạo tối đa một auction order với unique `(sourceType, sourceReference)`, dùng product/price/buyer/seller snapshot và gắn inventory reservation hiện có. Auction Service không ghi trực tiếp order tables.
5. Winner có 24 giờ thanh toán. Payment success cho phép inventory đi tiếp sang picking; timeout phát `AuctionPaymentTimeout`, áp penalty 10 điểm idempotently, release reservation và đánh dấu settlement `PAYMENT_TIMEOUT`. Seller có thể tạo auction mới; không tự động chuyển winner sang runner-up.
6. Settlement được finalize một lần; duplicate job/event không thể tạo thêm order, winner hoặc penalty.

### 8.6 Inventory reservation and ledger

- Balance key `(skuId, warehouseId)` với invariant `totalQty = availableQty + reservedQty + unavailableQty`; mọi trường không âm.
- Checkout reserve tại confirm checkout, TTL 30 phút. Auction reserve SKU khi auction được tạo; cancel/no-bid/payment-timeout release. Reservation request có SKU, warehouse, quantity, reference và expiry.
- Mỗi movement trong transaction: reserve `available→reserved`; release `reserved→available`; pick `reserved→unavailable`; dispatch `unavailable→out of total`; return nhập `unavailable` cho tới khi kiểm tra xong. Khi hủy sau pick, dùng movement bù để đưa hàng về available/unavailable theo tình trạng thực.
- Expiry worker chỉ release reservation còn `RESERVED`, quá hạn và không gắn với state đã commit; conditional update + unique movement reference ngăn release hai lần.
- Ledger append-only; điều chỉnh luôn tạo movement `ADJUSTMENT` có lý do, actor, before/after và correlation ID.
- Khi multi-warehouse flag tắt, dùng kho mặc định `WH_001`; khi bật, ưu tiên ít kho nhất đủ hàng và không quá 2 kho/order.

### 8.7 Shipping flow

1. Quote chuẩn hóa địa chỉ/kiện hàng, gọi GHN/GHTK qua carrier adapter với timeout 3000 ms, retry tối đa 3 cho lỗi transient và trả carrier/service/ETA/cost.
2. Free shipping khi merchandise subtotal sau discount và trước tax/shipping đạt ngưỡng 100 theo currency order; quote có TTL và được revalidate tại checkout.
3. Sau payment success, worker tạo shipment async và ghi tracking number; shipment creation có idempotency theo order/fulfillment group.
4. Carrier callback hoặc polling xác minh chữ ký, event ID, reference và mapping external status → internal status. Chỉ trạng thái hợp lệ mới được apply; duplicate callback được dedupe.
5. Circuit breaker tách theo carrier; sau 5 lỗi trong 30 giây mở 30 giây rồi half-open probe. Nếu carrier mặc định lỗi, thử carrier hỗ trợ quote thay thế; order paid không bị rollback.
6. Manual override cần quyền `SHIPPING.MANUAL_OVERRIDE`, reason bắt buộc và audit before/after; không sửa/xóa carrier history.
7. Metrics gồm delivery success rate, transit duration, error rate, quote latency và retry count theo carrier.

### 8.8 Notification and broker outage

- Business service writes domain row and outbox row in the same local DB transaction.
- Outbox publisher retries delivery to broker; consumer stores `processed_events` before/with work and is idempotent.
- Notification consumer maps event type → recipient(s) → template → channels/preferences; one event can yield multiple deliveries.
- Transactional order/payment notifications ignore user preference disabling, as required by SRS.
- Transient failures retry up to `NOTIFICATION_RETRY_LIMIT=3`; permanent failures are marked failed/no retry; preserve attempt records and dead-letter exhausted deliveries.
- Broker health worker periodically checks connectivity; after confirmed failure emit `MessageBrokerUnavailable`; on recovery emit `MessageBrokerRecovered`.
- During broker outage, async downstream operations pause/retry, while local business transactions that can safely commit with outbox continue. Functions that truly require another service synchronously must return a controlled pending/unavailable state instead of pretending success.

---

## 9. Event contract catalogue

### 9.1 Event envelope

**[DESIGN]** Tất cả event nên dùng envelope có version và metadata thống nhất:

```json
{
  "eventId": "uuid",
  "eventType": "BidPlaced",
  "eventVersion": 1,
  "occurredAt": "2026-10-11T03:00:00.000Z",
  "producer": "auction-service",
  "aggregateType": "Auction",
  "aggregateId": "...",
  "aggregateVersion": 12,
  "traceId": "...",
  "correlationId": "...",
  "actor": { "type": "USER", "id": "..." },
  "data": {}
}
```

Payload phải có schema rõ, field required/optional, dữ liệu nhạy cảm phải mask. Contract có version; không đổi breaking field âm thầm. Consumers cần idempotent và chịu được duplicate/out-of-order events. Ghi outbox trong local transaction; event logs tự động nhận event và lưu nội dung được phép lưu.

### 9.2 Danh sách event SRS — đầy đủ theo nhóm

| Domain | Event IDs từ SRS | Consumer/ý nghĩa dự kiến |
|---|---|---|
| Identity | `UserRegistered`, `UserUpdated`, `UserDeleted`, `UserPasswordChanged`, `UserPasswordReset`, `UserLoggedIn`, `UserLoggedOut`, `UserRoleAssigned` | Audit, notification, cache/projection invalidation, policy analytics. Password/token tuyệt đối không nằm trong payload. |
| Catalog | `ProductCreated`, `ProductUpdated`, `ProductDeleted`, `ProductStatusChanged`, `CategoryCreated`, `CategoryUpdated`, `CategoryDeleted` | Search index, discovery projection, cache invalidation, event logs. |
| Cart/checkout | `CartCreated`, `CartItemAdded`, `CartItemUpdated`, `CartItemRemoved`, `CartExpired`, `CheckoutStarted` | Analytics/notification khi phù hợp; payload không cần mang PII không liên quan. |
| Orders/payment/refund | `OrderCreated`, `OrderCancelled`, `OrderPaid`, `OrderPaymentFailed`, `OrderCompleted`, `OrderRefundRequested`, `OrderRefundCompleted` | Fulfillment, notification, reputation, invoice/receipt, transaction summary. |
| Auction | `AuctionCreated`, `AuctionScheduled`, `AuctionStarted`, `BidPlaced`, `Outbid`, `AuctionCancelled`, `AuctionEnded`, `AuctionWon`, `AuctionFailed`, `AuctionPaymentTimeout`, `AuctionSettled` | Notification, Commerce order trigger, reputation, catalog discovery. `AuctionWon` tạo winner/settlement intent; `AuctionSettled` xác nhận trạng thái settlement cuối cùng. Consumer Commerce chỉ tạo order theo một idempotent settlement command. |
| Inventory | `InventoryChecked`, `InventoryReserved`, `InventoryReleased`, `InventoryCommitted`, `InventoryAdjusted`, `InventoryReservationExpired` | Checkout/order, audit, fulfillment projections. Quantity changes must be idempotent. |
| Shipping | `ShippingQuoteRequested`, `ShipmentCreated`, `ShipmentPickedUp`, `ShipmentInTransit`, `ShipmentDelivered`, `ShipmentFailed`, `ShipmentReturned` | Order tracking, notification, stock flow, carrier metrics. |
| Notification | `NotificationCreated`, `NotificationSent`, `NotificationFailed` | History, retry tracking, event logs/metrics. Avoid event loop (notification event must not trigger itself indefinitely). |
| Reputation | `UserRated`, `ReputationScoreUpdated`, `ReputationPenaltyApplied`, `TrustLevelChanged` | Rating projections, eligibility cache invalidation, notifications/audit. |
| Configuration / health | `SystemConfigUpdated`, `SystemHealthCheckFailed`, `SystemHealthCheckRecovered`, `MessageBrokerUnavailable`, `MessageBrokerRecovered` | Monitoring, alerting, operations audit. |

Danh sách trên giữ nguyên mọi Event ID đã liệt kê trong SRS.

### 9.3 Event payload tối thiểu theo domain

| Event | Payload tối thiểu đề xuất |
|---|---|
| User lifecycle | `userId`, `action`, `changedFields` (không gồm password), `actorId`, `occurredAt`. |
| Product lifecycle | `productId`, `sellerId`, `status?`, `categoryId?`, `catalogVersion`. |
| `OrderCreated` | `orderId`, `orderNumber`, `sourceType`, `sourceReference`, `buyerId`, `sellerIds`, `total`, `currency`, `createdAt`. |
| `OrderPaid` / failed | `orderId`, `paymentId`, `amount`, `currency`, `provider`, `providerReferenceMasked`, `status`, `occurredAt`. |
| `OrderRefundRequested/Completed` | `orderId`, `refundId`, `amount`, `currency`, `reasonCode`, `status`. |
| `BidPlaced` | `auctionId`, `bidId`, `bidderId`, `amount`, `currency`, `bidTime`, `newCurrentPrice`, `endsAt`, `aggregateVersion`. |
| `Outbid` | `auctionId`, `previousBidderId`, `newBidId`, `newAmount`, `occurredAt`; never disclose restricted history outside permissions. |
| Auction result | `auctionId`, `result`, `winnerId?`, `finalPrice?`, `settlementId`, `paymentDeadlineAt?`. |
| Inventory movement | `movementId`, `skuId`, `warehouseId`, `quantity`, `movementType`, `referenceType`, `referenceId`, `reservationId?`. |
| Shipment status | `shipmentId`, `orderId`, `carrier`, `trackingNumberMasked?`, `externalStatus`, `internalStatus`, `occurredAt`. |
| Notification delivery | `notificationId`, `userId`, `channel`, `deliveryStatus`, `attempt`, `errorCode?`. |
| Reputation | `userId`, `oldScore`, `newScore`, `oldTrustLevel`, `newTrustLevel`, `sourceType`, `sourceId`. |
| System health | `component`, `status`, `checkedAt`, `errorClass?`, `recoveredAt?`. |

**Event IDs mở rộng của backend** (ngoài 64 event ID gốc, phục vụ các module trong phạm vi dự án): `InvoiceGenerated`, `PromotionCreated`, `PromotionUpdated`, `PromotionActivated`, `PromotionRedeemed`, `PromotionRedemptionReleased`, `ProductReviewCreated`, `ProductReviewModerated`, `SupportCaseOpened`, `SupportCaseAssigned`, `SupportCaseResolved`, `ReportExported`, `ShipmentCreationRequested`, `PaymentReconciliationRequired`. Chúng thuộc event contract của backend và không thay đổi danh mục 64 event ID gốc của SRS.

---

## 10. RBAC và phân quyền

### 10.1 Cách thực thi

- Dùng privilege codes đúng theo SRS, không chỉ dựa trên tên role viết cứng trong controller.
- `JwtAuthGuard` xác thực danh tính; `PermissionsGuard` kiểm tra privilege; service vẫn kiểm tra ownership và business eligibility.
- Decorator gợi ý: `@RequirePrivileges('PRODUCT.CREATE')`; endpoint public khai báo rõ `@Public()`; mặc định deny nếu route quản trị quên gắn policy.
- Permission không thay thế ownership: Seller chỉ sửa product/auction của mình; Buyer chỉ xem cart/order/notification của mình; Support không mặc nhiên có quyền xem data nhạy cảm vượt privilege.
- Role assignment và privilege changes đều audit; không cho user tự nâng role qua profile update.
- Một user có thể có nhiều role; effective permissions là union của privilege được gán. Object-level authorization luôn được áp dụng độc lập và không có implicit deny rule.

### 10.2 Ma trận quyền đầy đủ theo SRS

`A` = Admin, `S` = Seller, `B` = Buyer, `SS` = Support Staff. Danh mục chứa đủ 65 privilege codes; dấu ✓ phản ánh đúng bảng Privileges List trong SRS.

| Privilege | A | S | B | SS |
|---|:---:|:---:|:---:|:---:|
| `AUTH.LOGIN` | ✓ | ✓ | ✓ | ✓ |
| `AUTH.LOGOUT` | ✓ | ✓ | ✓ | ✓ |
| `PROFILE.VIEW` | ✓ | ✓ | ✓ | ✓ |
| `PROFILE.UPDATE` | ✓ | ✓ | ✓ | ✓ |
| `PROFILE.CHANGE_PASSWORD` | ✓ | ✓ | ✓ | ✓ |
| `PROFILE.RESET_PASSWORD` | ✓ | ✓ | ✓ | ✓ |
| `USER.CREATE` | ✓ |  |  |  |
| `USER.UPDATE` | ✓ |  |  | ✓ |
| `USER.DELETE` | ✓ |  |  |  |
| `USER.VIEW` | ✓ |  |  | ✓ |
| `USER.LIST` | ✓ |  |  | ✓ |
| `USER.CHANGE_PASSWORD` | ✓ |  |  |  |
| `USER.REPUTATION.VIEW` | ✓ |  |  | ✓ |
| `USER.REPUTATION.ADJUST` | ✓ |  |  |  |
| `ROLE.CREATE` | ✓ |  |  |  |
| `ROLE.UPDATE` | ✓ |  |  |  |
| `ROLE.DELETE` | ✓ |  |  |  |
| `ROLE.VIEW` | ✓ |  |  | ✓ |
| `ROLE.LIST` | ✓ |  |  | ✓ |
| `PRODUCT.CREATE` | ✓ | ✓ |  |  |
| `PRODUCT.UPDATE` | ✓ | ✓ |  |  |
| `PRODUCT.DELETE` | ✓ | ✓ |  |  |
| `PRODUCT.VIEW` | ✓ | ✓ | ✓ | ✓ |
| `PRODUCT.LIST` | ✓ | ✓ | ✓ | ✓ |
| `PRODUCT.SEARCH` | ✓ | ✓ | ✓ | ✓ |
| `CATEGORY.CREATE` | ✓ |  |  |  |
| `CATEGORY.UPDATE` | ✓ |  |  |  |
| `CATEGORY.DELETE` | ✓ |  |  |  |
| `CATEGORY.VIEW` | ✓ | ✓ | ✓ | ✓ |
| `CATEGORY.LIST` | ✓ | ✓ | ✓ | ✓ |
| `CART.CREATE` |  |  | ✓ |  |
| `CART.UPDATE` |  |  | ✓ |  |
| `CART.REMOVE_ITEM` |  |  | ✓ |  |
| `CART.VIEW` |  |  | ✓ |  |
| `CHECKOUT.START` |  |  | ✓ |  |
| `ORDER.CREATE` |  |  | ✓ |  |
| `ORDER.CANCEL` | ✓ |  | ✓ | ✓ |
| `ORDER.VIEW` | ✓ | ✓ | ✓ | ✓ |
| `ORDER.LIST` | ✓ | ✓ | ✓ | ✓ |
| `ORDER.REFUND` | ✓ |  |  | ✓ |
| `AUCTION.CREATE` | ✓ | ✓ |  |  |
| `AUCTION.UPDATE` | ✓ | ✓ |  |  |
| `AUCTION.CANCEL` | ✓ | ✓ |  |  |
| `AUCTION.ADMIN_CANCEL` | ✓ |  |  |  |
| `AUCTION.VIEW` | ✓ | ✓ | ✓ | ✓ |
| `AUCTION.LIST` | ✓ | ✓ | ✓ | ✓ |
| `AUCTION.BID` |  |  | ✓ |  |
| `AUCTION.VIEW_BID_HISTORY` | ✓ | ✓ | ✓ | ✓ |
| `SHIPPING.QUOTE` | ✓ | ✓ | ✓ | ✓ |
| `SHIPPING.CREATE_SHIPMENT` | ✓ |  |  | ✓ |
| `SHIPPING.VIEW_SHIPMENT` | ✓ | ✓ | ✓ | ✓ |
| `SHIPPING.UPDATE_STATUS` | ✓ |  |  | ✓ |
| `SHIPPING.MANUAL_OVERRIDE` | ✓ |  |  | ✓ |
| `REPUTATION.VIEW` | ✓ | ✓ | ✓ | ✓ |
| `REPUTATION.RATE` |  | ✓ | ✓ |  |
| `REPUTATION.PENALTY.VIEW` | ✓ |  |  | ✓ |
| `REPUTATION.PENALTY.APPLY` | ✓ |  |  |  |
| `NOTIFICATION.VIEW` | ✓ | ✓ | ✓ | ✓ |
| `NOTIFICATION.MANAGE_PREFERENCE` |  | ✓ | ✓ |  |
| `EVENT_LOG.VIEW` | ✓ |  |  | ✓ |
| `EVENT_LOG.VIEW_DETAIL` | ✓ |  |  | ✓ |
| `AUDIT_LOG.VIEW` | ✓ |  |  |  |
| `SYSTEM.CONFIG.VIEW` | ✓ |  |  |  |
| `SYSTEM.CONFIG.UPDATE` | ✓ |  |  |  |
| `SYSTEM.HEALTH.VIEW` | ✓ |  |  | ✓ |

### 10.3 Quyền mở rộng cho các module trong phạm vi dự án

Các privilege code sau bổ sung kiểm soát cho promotions/product review/support/reporting và admin order status management; chúng không thay thế bất kỳ 65 code nào trong SRS.

| Privilege bổ sung | Admin | Seller | Buyer | Support Staff | Phạm vi |
|---|---:|---:|---:|---:|---|
| `PROMOTION.MANAGE` | ✓ |  |  |  | CRUD campaign/discount code |
| `PROMOTION.APPLY` |  |  | ✓ |  | Áp dụng mã vào cart/checkout của chính mình |
| `PRODUCT_REVIEW.CREATE` |  |  | ✓ |  | Verified purchase, order item thuộc user |
| `PRODUCT_REVIEW.VIEW` | ✓ | ✓ | ✓ | ✓ | Public review được publish |
| `PRODUCT_REVIEW.MODERATE` | ✓ |  |  |  | Ẩn/khôi phục/xóa review có audit |
| `SUPPORT_CASE.CREATE` |  | ✓ | ✓ |  | Tạo case do chính mình sở hữu |
| `SUPPORT_CASE.VIEW_QUEUE` |  |  |  | ✓ | Xem/nhận case support |
| `SUPPORT_CASE.MANAGE` | ✓ |  |  | ✓ | Assignment/status/resolve; Support không sửa order/payment trực tiếp ngoài quyền gốc |
| `REPORT.VIEW` | ✓ |  |  |  | KPI/report/export tổng hợp |
| `ORDER.STATUS.MANAGE` | ✓ |  |  |  | Admin chuyển trạng thái order qua state machine có kiểm tra hợp lệ |

**Object-level authorization:** quyền ở trên luôn đi kèm kiểm tra người sở hữu/participant; quyền `ORDER.VIEW` hoặc `SHIPMENT.VIEW` không cho phép đọc dữ liệu của user bất kỳ. Manager được biểu diễn bằng role tùy chỉnh được Admin cấp privilege, không hardcode role code riêng.

---

## 11. Danh sách cấu hình — đầy đủ theo SRS

Tất cả cấu hình nên có typed schema, default, phạm vi môi trường, validation và audit thay đổi. Giá trị mặc định dưới đây giữ theo SRS. Những config có tính secret (provider API key, credential) không nằm trong database config công khai; dùng secret manager.

| Configuration | Default theo SRS | Cách áp dụng đề xuất |
|---|---|---|
| `SYSTEM_ENV` | `DEV` | Enum `DEV/STAGING/PROD`; không cho sửa runtime tùy tiện. |
| `SYSTEM_TIMEZONE` | `UTC` | Storage UTC; timezone chỉ cho logic/display đã định nghĩa. |
| `SESSION_TIMEOUT_MINUTES` | `30` | Idle timeout của session; request/refresh sau 30 phút không hoạt động phải xác thực lại dù JWT còn hạn. |
| `MAX_LOGIN_ATTEMPTS` | `5` | 5 failed attempts trong `LOGIN_ATTEMPT_WINDOW_MINUTES=15` khóa đăng nhập 15 phút; thành công reset bộ đếm. |
| `PASSWORD_POLICY` | `STANDARD` | Policy: 10–128 ký tự, có chữ và số, blocklist password phổ biến/đã lộ, hash Argon2id. |
| `ACCESS_TOKEN_EXPIRY_MINUTES` | `60` | Access JWT TTL; expiry được xác thực ở mọi service. |
| `ALLOW_SELF_REGISTRATION` | `true` | Gate đăng ký công khai. |
| `DEFAULT_USER_ROLE` | `USER` | Role `USER` có quyền buyer cơ bản; role SELLER/ADMIN/SUPPORT_STAFF được cấp riêng theo role management. |
| `USER_SOFT_DELETE` | `true` | Soft-delete user, giữ audit/history. |
| `DEFAULT_ROLE_PRIVILEGES` | `READ_ONLY` | Bundle: PROFILE.VIEW, PRODUCT.VIEW/LIST/SEARCH, CATEGORY.VIEW/LIST, AUCTION.VIEW/LIST, ORDER.VIEW/LIST (own/participant scope), SHIPPING.QUOTE, SHIPPING.VIEW_SHIPMENT (participant scope), REPUTATION.VIEW, NOTIFICATION.VIEW. |
| `PRODUCT_STATUSES` | `DRAFT, ACTIVE, INACTIVE` | Allow-list state. |
| `MAX_PRODUCT_IMAGES` | `5` | Validate image count server-side. |
| `ALLOW_PRODUCT_DELETE_WITH_ORDER` | `false` | Block delete nếu đã gắn order. |
| `PRODUCT_AUCTION_ENABLED` | `true` | Gate auction listing cho product. |
| `CATEGORY_MAX_LEVEL` | `3` | Chặn cây danh mục vượt cấp. |
| `ALLOW_CATEGORY_DELETE_WITH_PRODUCT` | `false` | Chặn delete category có product; luôn chặn delete khi còn child category. |
| `CATEGORY_DEFAULT_SORT` | `NAME_ASC` | Default sort. |
| `MAX_ACTIVE_CART_PER_USER` | `1` | Unique active cart logic/constraint. |
| `CART_EXPIRATION_DAYS` | `7` | Scheduled expiration. |
| `ALLOW_GUEST_CART` | `true` | Bật/tắt guest cart. |
| `CART_MERGE_ON_LOGIN` | `true` | Merge theo SKU: cộng quantity, giới hạn ở available stock; dùng server price mới nhất và trả summary dòng bị điều chỉnh. |
| `CHECKOUT_PRICE_REVALIDATION` | `true` | Re-read product pricing/status at checkout. |
| `CHECKOUT_TIMEOUT_MINUTES` | `15` | Checkout session expiration. |
| `ORDER_IDEMPOTENCY_ENABLED` | `true` | Bắt buộc idempotency cho create order. |
| `PAYMENT_PROVIDER` | `STRIPE` | Provider adapter đang active. |
| `PAYMENT_RETRY_LIMIT` | `3` | Tối đa 3 automatic retries cho lỗi transient; user retry tạo attempt mới và idempotency key mới. |
| `PAYMENT_CALLBACK_TIMEOUT_MINUTES` | `10` | Nếu provider chưa callback trong 10 phút, đánh dấu RECONCILIATION_REQUIRED và enqueue kiểm tra trạng thái provider; không tự mark PAID/FAILED. |
| `PAYMENT_IDEMPOTENCY_WINDOW_MINUTES` | `60` | Window dedupe provider callback; không bỏ qua business-state validation. |
| `AUCTION_MIN_DURATION_MINUTES` | `60` | Validate thời lượng tối thiểu. |
| `AUCTION_MAX_DURATION_HOURS` | `168` | Validate thời lượng tối đa =7 ngày. |
| `DEFAULT_BID_INCREMENT` | `10` | Increment fallback theo currency của auction/SKU; client không thể tự thay config. |
| `MAX_ACTIVE_AUCTIONS_PER_SELLER` | `5` | Kiểm tra atomic khi tạo/activate auction. |
| `ANTI_SNIPING_ENABLED` | `true` | Enable end-time extension. |
| `ANTI_SNIPING_EXTENSION_MINUTES` | `5` | Khi bid vào cửa sổ 5 phút cuối, extend 5 phút; cap 3 lần theo `ANTI_SNIPING_MAX_EXTENSIONS` bổ sung. |
| `AUCTION_PAYMENT_DEADLINE_HOURS` | `24` | Deadline cho winner payment. |
| `DEFAULT_WAREHOUSE_ID` | `WH_001` | Phải tồn tại và ACTIVE; fallback khi multi-warehouse off. |
| `INVENTORY_RESERVATION_TIMEOUT_MINUTES` | `30` | Worker chỉ release reservation còn RESERVED và quá hạn; payment/pick/commit được bảo vệ bằng conditional state transition. |
| `ALLOW_OVERSELL` | `false` | Reserve transaction không cho available âm. |
| `MAX_WAREHOUSES_PER_ORDER` | `2` | Enforce cùng feature flag multi-warehouse. |
| `SUPPORTED_CARRIERS` | `GHN, GHTK` | Adapter allow-list. |
| `DEFAULT_CARRIER` | `GHN` | Chỉ chọn nếu carrier enabled/healthy và hỗ trợ dịch vụ. |
| `SHIPPING_API_TIMEOUT_MS` | `3000` | Timeout per external request. |
| `SHIPPING_RETRY_LIMIT` | `3` | Retry theo error type; dùng idempotency cho create shipment. |
| `FREE_SHIPPING_THRESHOLD` | `100` | Đạt ngưỡng theo subtotal sau discount, trước tax/shipping, trong currency của order; xét một lần trên order. |
| `EMAIL_NOTIFICATION_ENABLED` | `true` | Channel gate. |
| `PUSH_NOTIFICATION_ENABLED` | `true` | Channel gate. |
| `SMS_NOTIFICATION_ENABLED` | `false` | SMS off by default. |
| `NOTIFICATION_RETRY_LIMIT` | `3` | Retry transient error. |
| `TRANSACTIONAL_NOTIFICATION_MANDATORY` | `true` | Không cho tắt notification đơn hàng/thanh toán. |
| `MIN_REPUTATION_TO_BID` | `40` | Check khi bidder đặt giá; cache invalidation khi score đổi. |
| `MIN_REPUTATION_TO_SELL` | `50` | Check khi seller tạo auction. |
| `TRUST_LEVEL_THRESHOLDS` | `CONFIGURED` | Seeded bands: NEW 0–39, STANDARD 40–59, TRUSTED 60–79, HIGH_TRUST 80–100; Admin config can version updates. |
| `PAYMENT_TIMEOUT_PENALTY_SCORE` | `10` | Penalty mặc định khi winner timeout payment. |
| `FEATURE_AUCTION_ENABLED` | `true` | Feature flag toàn hệ thống. |
| `FEATURE_MULTI_WAREHOUSE_ENABLED` | `false` | Khi false chỉ dùng kho mặc định/one warehouse. |
| `FEATURE_SMS_NOTIFICATION_ENABLED` | `false` | Master feature gate; SMS chỉ gửi khi cả feature flag và `SMS_NOTIFICATION_ENABLED` đều true. |
| `FEATURE_REPUTATION_ENFORCEMENT` | `true` | Khi bật, chặn hành động không đạt threshold; khi tắt, không chặn theo score nhưng vẫn ghi score/penalties/audit. |

**Config precedence:** `FEATURE_SMS_NOTIFICATION_ENABLED` là master feature gate, `SMS_NOTIFICATION_ENABLED` là channel opt-in; SMS chỉ bật khi cả hai true. `SESSION_TIMEOUT_MINUTES` là idle timeout, còn `ACCESS_TOKEN_EXPIRY_MINUTES` là lifetime tối đa của access token; session inactive timeout luôn được ưu tiên và buộc login/refresh lại.

**Configuration bổ sung của baseline triển khai** (không thay thế 57 config trong SRS):

| Key | Default | Mục đích |
|---|---:|---|
| `LOGIN_LOCKOUT_MINUTES` | `15` | Cooldown sau số lần login sai vượt ngưỡng |
| `LOGIN_ATTEMPT_WINDOW_MINUTES` | `15` | Cửa sổ đếm failed login |
| `PASSWORD_RESET_TOKEN_TTL_MINUTES` | `15` | TTL token reset password |
| `ANTI_SNIPING_MAX_EXTENSIONS` | `3` | Cap gia hạn auction chống kéo dài vô hạn |
| `PRODUCT_REVIEW_EDIT_WINDOW_DAYS` | `7` | Thời gian buyer được tự sửa review |
| `SUPPORT_ATTACHMENT_MAX_MB` | `10` | Kích thước tối đa mỗi file đính kèm support case |
| `REPORT_EXPORT_MAX_ROWS` | `100000` | Giới hạn export CSV một lần |
| `CIRCUIT_BREAKER_FAILURE_THRESHOLD` | `5` | Số lỗi liên tiếp trước khi mở circuit theo carrier |
| `CIRCUIT_BREAKER_OPEN_SECONDS` | `30` | Thời gian circuit mở trước half-open probe |

---

## 12. Bảo mật, dữ liệu nhạy cảm và kiểm soát truy cập

1. **OAuth 2.0 + JWT**: Identity Service hỗ trợ Authorization Code + PKCE; access token có issuer/audience/expiry/session ID; refresh token rotation/revocation. Session idle timeout 30 phút luôn có hiệu lực kể cả token chưa hết TTL.
2. **Password**: hash bằng Argon2id; tuyệt đối không log/lưu plain text. `STANDARD` là 10–128 ký tự, bắt buộc có chữ và số, từ chối password phổ biến/đã lộ; change password kiểm tra password hiện tại và từ chối password mới trùng password cũ.
3. **HTTPS/TLS**: tất cả traffic ngoài qua HTTPS; mTLS service-to-service có thể áp dụng theo SRS.
4. **RBAC + object scope**: privilege guard + owner/participant check trong use case; default deny cho admin endpoints.
5. **Rate limiting**: login/reset/bid/payment callback/carrier callback/public search. Không chỉ dùng in-memory limiter khi scale nhiều replicas; dùng Redis hoặc gateway capable.
6. **PII**: identity number mã hóa at rest, mask trong list/log. Address, phone, email chỉ lộ theo đúng actor/resource policy.
7. **Payment compliance**: không lưu card number/CVV; provider payment references lưu encrypted-at-rest bằng envelope encryption/KMS và mask trong logs. Verify provider webhook signature/event freshness, amount, currency và order reference.
8. **Secrets**: `.env` cho local/non-sensitive config; production secret manager/Vault/cloud service. Không commit `.env`, private keys, API keys hay tokens.
9. **Input/output security**: DTO whitelist, `forbidNonWhitelisted`, sanitize rendered content để chống XSS, parameterized query/ORM, validate upload URLs/content types nếu upload được mở.
10. **Auditability**: login, user/role changes, product moderation, orders, payments/refunds, auctions/bids/results, inventory adjustment, shipment overrides, configuration, reputation/penalty đều audit.
11. **Abuse controls**: bid rate limit theo user/IP/auction; không tin timestamp/client amount; kiểm tra spam/races; policy ban/penalty do reputation service thực thi.
12. **Webhook endpoint**: không yêu cầu JWT người dùng, nhưng bắt buộc signature verification, raw-body handling nếu provider cần, idempotency và anti-replay.
13. **CORS/headers**: allow-origin cụ thể theo môi trường; security headers; tránh `*` trong production khi dùng credential cookies.
14. **Data retention**: order/payment/refund/invoice records ≥5 năm; auction/bid/settlement history ≥3 năm; system/event logs ≥90 ngày; audit/reputation ledger ≥5 năm. Bản ghi hết hạn được archive/anonymize theo policy, giữ immutable evidence và không xóa dữ liệu còn liên kết với giao dịch đang tranh chấp.

---

## 13. Data consistency, idempotency và distributed system

### 13.1 Local transaction boundary

Mỗi transaction DB chỉ bao gồm dữ liệu do service đó sở hữu. Không sử dụng một transaction tưởng tượng để khóa nhiều database/service qua HTTP. Cross-service workflow dùng saga/process manager, command/event, retry và compensating action.

### 13.2 Transactional outbox/inbox

- Khi cập nhật domain state, cùng local DB transaction ghi `outbox_event`.
- Worker publish outbox đến broker và chỉ đánh dấu published sau publisher-confirm.
- Consumer nhận message, insert `processed_events`/inbox idempotency record và cập nhật domain state trong một local transaction.
- Duplicate delivery là bình thường; consumer phải chịu được.
- Có retry với exponential backoff/jitter, dead-letter queue, alert khi queue lag vượt ngưỡng.
- Event có ordering key theo aggregate (`auctionId`, `orderId`, `shipmentId`) khi cần giữ thứ tự.

### 13.3 Idempotency theo critical path

| Operation | Khóa/nguồn dedupe | Quy tắc |
|---|---|---|
| Order creation | `Idempotency-Key` + unique auction source/checkout session | Cùng key + request hash trả kết quả trước; khác payload thì 409. |
| Payment callback | provider event ID + provider payment ref/status | Process một lần; callback đến sai thứ tự không được hạ `PAID` về `FAILED`. |
| Refund request | client key + unique provider refund reference | Không tạo refund thứ hai khi retry. |
| Bid placement | client request key/bid ID + auction transaction/version check | Không double-insert cùng request; không chấp nhận stale current price nếu rule không cho. |
| Auction ending/settlement | unique settlement per auction + persistent job claim | Chỉ một winner/order/timeout penalty. |
| Inventory reserve/release/commit | command idempotency key + reference ID + status check | Mỗi movement chỉ được áp dụng một lần. |
| Shipment creation | order/shipment fulfillment key + carrier idempotency where supported | Không tạo hai shipment do timeout/retry. |
| Notification delivery | notification ID + channel + event ID | Retry không tạo lịch sử giả; ghi attempt riêng. |

### 13.4 Ràng buộc dữ liệu/atomicity

- Unique: user email theo policy, role code, `orderNumber`, `auctionId` settlement, `(auctionId, requestId)`, `(skuId, warehouseId)`, provider event ID, consumer/event ID.
- Check constraints: non-negative inventory and price amounts, valid intervals (`endsAt > startsAt`), rating score in [1,5], reputation score in [0,100], no negative quantities.
- State machine transition chạy trong transaction với version check; không update status trực tiếp bằng generic repository method.
- Database isolation/locking được chọn theo operation; bid/reservation cần contention/load tests, không dựa duy nhất vào optimistic assumption mà không retry/catch conflict.

---

## 14. Non-functional requirements (NFR) và cách đáp ứng

### 14.1 SLA / throughput theo SRS

| Chỉ tiêu SRS | Mục tiêu | Chiến lược triển khai/kiểm thử |
|---|---:|---|
| Login/authentication latency | ≤500 ms | Index lookup, password hash cost hợp lý, cache permission khi an toàn, load test. |
| Product search | ≤800 ms | Index/optimized query, pagination, cache/read projection, benchmark với dataset đại diện. |
| Add to cart | ≤500 ms | Tối giản synchronous dependencies, cache catalog reads, transactional cart write. |
| Order creation | ≤1.5 s | Idempotency, local transaction, async events; tránh đợi notification/shipping carrier trong request. |
| Auction bid placement | ≤300 ms | Critical path riêng, DB transaction tối ưu, index, connection pool, Redis cache chỉ hỗ trợ, no synchronous notification fanout. |
| Notification delivery | ≤1 s async | Queue consumer scaling, pre-render templates/cache recipient prefs; đo publish-to-provider/accepted timing definition. |
| Catalog throughput | ≥1,000 req/s | Stateless replicas, caching/indexing; load test. |
| Commerce throughput | ≥500 req/s | Scale out, connection pooling, DB capacity/load test. |
| Auction | ≥3,000 bids/min | 50 bids/s trung bình theo target; test burst trên cùng một auction và nhiều auction. |
| Notification | ≥10,000 messages/min | Queue consumer concurrency, provider quotas, backpressure and DLQ. |
| Core platform availability | 99.9% | Redundancy, health checks, controlled deployment, backup/restore drills. |
| Auction availability | 99.5% | Dedicated replicas/DB resources, durable bid persistence, recovery test. |
| Payment integration availability | Provider-defined | Timeout, max 3 retries, reconcile tooling, clear pending state. |

**Acceptance baseline:** các số SLA bên dưới được đo ở p95 trong load test với request mix đại diện; p99 được theo dõi và cảnh báo khi vượt 2 lần SLA trong 5 phút. Throughput được test đồng thời với dữ liệu đủ lớn, không tắt logging/security, và có ít nhất hai replicas mỗi stateless service.

### 14.2 Availability/reliability

- Stateless HTTP instances, horizontal scaling.
- Health/readiness/liveness khác nhau; readiness không nên làm toàn bộ app chết chỉ vì một dependency không critical.
- Timeout mọi external dependency; retry chỉ cho lỗi transient và request idempotent; exponential backoff+jitter.
- Circuit breaker tách biệt từng carrier/payment provider.
- Queue durable, persistent messages, publisher confirm, DLQ và alert.
- Payment timeout tối đa 3 retries theo policy; có manual reconciliation.
- Auction bid durable; restart/redeploy không mất accepted bids.
- Deploy rolling/blue-green, schema expand-contract migration để không downtime.
- Notification/search/reporting eventual consistency; không cho lỗi non-critical làm thất bại order processing.

### 14.3 Observability

- Structured log JSON có `timestamp`, `level`, `service`, `environment`, `traceId`, `spanId`, `requestId`, `eventType`, `maskedUserId`, `errorCode`.
- Level bắt buộc INFO/WARN/ERROR. Không ghi password/access token/refresh token/card data/full identity number.
- Metrics: request rate, error rate, latency histogram p95/p99, queue lag, outbox age, DB pool wait, connection counts, bid rejection/conflict rate, payment pending age, reservation expiration, carrier error/latency, notification retries.
- Alert khi error rate >1% hoặc latency vượt SLA như SRS; thêm alert broker unavailable, DLQ backlog, checkout stuck, auction settlement lag, payment reconciliation pending.
- Distributed tracing mandatory cho checkout và auction settlement; propagate `traceId` qua HTTP/event/provider adapter.
- Dashboard theo service và business SLI; cấu hình cảnh báo và runbook.

### 14.4 Maintainability/testing

- Clean architecture/DDD boundaries và service ownership.
- Unit coverage ≥70%; không chỉ đo coverage, phải test nghiệp vụ critical.
- Unit tests: policy, validators, state transitions, pricing/reputation.
- Integration tests: repositories + real DB test container, constraints, outbox/inbox, provider adapters mocked/sandbox.
- E2E tests: auth/RBAC, CRUD, cart/checkout/payment webhook, auction concurrent bids, settlement timeout, inventory reservation race, shipping callback, notification preferences.
- Contract tests: OpenAPI, event schema consumer/provider compatibility.
- Load/stress tests: bid contention cùng auction, catalog 1,000 rps, Commerce 500 rps, notification 10,000/min; test recovery sau broker/DB/provider restart.
- Chaos/failure tests: duplicate/out-of-order webhooks, broker down, carrier timeout, consumer restart giữa transaction.

### 14.5 Deployment, backup, recovery và retention

- Build/test/deploy pipeline tự động; dependency lockfile và scanning.
- Docker image tối giản, chạy non-root; secrets inject lúc runtime.
- DB backup hằng ngày; RTO ≤4 giờ, RPO ≤15 phút theo SRS. Backup schedule alone có thể không đáp ứng RPO 15 phút; cần transaction log/WAL backup/replication phù hợp và phải diễn tập restore.
- Rolling/blue-green; migrations backward-compatible, không phát hành code và schema breaking cùng lúc.
- Data retention tối thiểu: Orders ≥5 năm; Auction history ≥3 năm; System logs ≥90 ngày.
- Audit logs immutable: append-only permissions, WORM archival; audit/security logs retained at least 5 years for critical actions, system/event logs at least 90 days.

---

## 15. Quyền sở hữu, ranh giới và luồng gọi giữa service

| Caller | Không được làm | Được làm qua API/event |
|---|---|---|
| Gateway | Không trực tiếp query domain DB; không quyết định bid/order/payment | Route request, enforce edge controls, attach correlation ID. |
| Catalog | Không query inventory/order DB | Gọi Inventory availability API hoặc tiêu thụ availability projection; publish product/category events. |
| Commerce | Không update inventory/auction tables | Gọi Fulfillment reservation API; consume auction settlement; publish order/payment/refund events. |
| Auction | Không tạo order trực tiếp; không update reputation DB | Call eligibility endpoint/read projection; publish bids/results; consume payment/timeout outcomes nếu contract yêu cầu. |
| Fulfillment | Không cập nhật order tables của Commerce | Consume OrderPaid/Cancelled/Auction reservation events; publish inventory/shipment events. |
| Notification | Không truy vấn tất cả service DB để dựng notification | Consume versioned event, gọi service API khi cần bổ sung dữ liệu tối thiểu, persist notifications/logs riêng. |
| User/Identity | Không ghi order/inventory/catalog | Expose profile/role/eligibility data qua API/events. |

Synchronous API chỉ dùng khi cần quyết định ngay để trả lời user (ví dụ reserve stock trước khi xác nhận checkout); async event phù hợp cho notification, search projection, analytics và theo dõi vận chuyển. Không chờ notification provider trong transaction đặt hàng.

---

## 16. Quy tắc nghiệp vụ baseline được áp dụng thống nhất

Các quy tắc trong bảng này biến yêu cầu SRS thành hành vi backend cụ thể. Chúng được triển khai tập trung trong domain/application services, không để frontend tự quyết định.

| Domain | Quy tắc triển khai thống nhất |
|---|---|
| Identity/login | Email, phone và identity-number hash phải unique. Login nhận email hoặc phone đã normalize. 5 lần sai trong 15 phút khóa 15 phút; phản hồi login/reset không tiết lộ account tồn tại. Token refresh được rotate; logout revoke session/refresh token. |
| Password | `STANDARD`: 10–128 ký tự, có chữ và số, từ chối password phổ biến/đã lộ; hash Argon2id. Đổi password yêu cầu password hiện tại và password mới; password mới không được trùng password hiện tại. Forgot password token dùng một lần, TTL 15 phút. |
| User/roles | Đăng ký tự do theo config tạo role `USER`, có quyền buyer cơ bản. User có thể có nhiều role; effective permissions là union. Seller/Admin/Support role được gán qua quản trị/role assignment. Role code unique; không xóa role đang được gán. |
| Product/SKU | Product mới ở `DRAFT`. Chỉ `ACTIVE` được search/mua/list auction. Giá, currency, stock identity, weight/dimensions quản lý theo SKU; Catalog là owner metadata/price, Fulfillment là owner quantities. Mỗi product tối đa `MAX_PRODUCT_IMAGES`. |
| Category | Cây category sâu tối đa 3. Chặn cycle, không xóa category đang có product hoặc child category. Default sort `NAME_ASC`; slug unique. |
| Product review | Buyer chỉ review sau `COMPLETED` order item đã mua; tối đa một review cho mỗi order item. Score 1–5; review bị moderation/dispute không tham gia public aggregate cho tới khi resolved. |
| Promotion | Mỗi order áp dụng tối đa một promotion; engine chọn mức giảm hợp lệ cao nhất. Hỗ trợ fixed/percentage, scope platform/seller/product/category, date window, min subtotal, max discount và usage limit. Redemption reserve khi checkout, commit sau payment success, release khi checkout expire/cancel/payment terminal failure. |
| Cart/checkout | Tối đa một active cart/user; guest cart có opaque token và TTL 7 ngày. Merge theo SKU cộng quantity nhưng không vượt stock. Checkout revalidate product status/price, reserve stock 30 phút, session timeout 15 phút; order chỉ tạo từ checkout hợp lệ hoặc auction settlement. |
| Payment/order | Payment callback xác minh signature, event ID, amount, currency và order reference. Idempotency theo key/provider event. Không mark order PAID từ frontend redirect. Provider callback chậm hơn 10 phút được reconcile. Refund chỉ tạo một lần cho cùng request key. |
| Order lifecycle | `PENDING_PAYMENT → PAID → PROCESSING → PARTIALLY_SHIPPED/SHIPPED → DELIVERED → COMPLETED`; cancellation/refund chỉ qua state machine. Order lưu product/address/pricing snapshots. Paid order hủy hợp lệ phải tạo refund; order đã dispatched không được hủy bằng endpoint thường, chuyển sang support/return flow. |
| Auction | Duration 60 phút–168 giờ; seller tối đa 5 active auctions; reputation seller ≥50, bidder ≥40. First bid ≥ starting price; các bid sau ≥ current price + increment. Bid không chấp nhận nếu `now >= endsAt`. Product chỉ có tối đa một active auction. |
| Anti-sniping/settlement | Bid trong 5 phút cuối kéo dài thêm 5 phút, tối đa 3 extensions. End worker khóa auction trước khi tính winner; một settlement/auction. Winner thanh toán trong 24 giờ; timeout phạt 10 điểm và release reservation; không tự động chuyển win cho runner-up. |
| Auction cancellation | Seller được hủy DRAFT/SCHEDULED hoặc ACTIVE chưa có bid. ACTIVE có bid chỉ Admin force-cancel; Admin hủy mọi trạng thái chưa SETTLED. Cancellation và settlement dùng cùng lock/version, release reservations và chặn mọi bid mới ngay khi trạng thái CANCELLED được commit. |
| Inventory | Unique `(skuId, warehouseId)`; invariant `total=available+reserved+unavailable`. Reserve `available→reserved`; pick `reserved→unavailable`; dispatch `unavailable→out of total`; release `reserved→available`. Append-only ledger; operation có idempotency key và atomic DB transaction. |
| Warehouse allocation | Khi multi-warehouse tắt, dùng duy nhất `DEFAULT_WAREHOUSE_ID`. Khi bật, chọn ít kho nhất đủ hàng, tối đa 2 kho, rồi xếp theo warehouse priority. |
| Shipping | GHN/GHTK qua adapters. Quote timeout 3000 ms, retry tối đa 3 lần cho transient failure. Create shipment chỉ sau payment success và phải idempotent. Callback xác minh signature/dedupe; carrier statuses được map sang internal enum. Circuit breaker độc lập mỗi carrier; provider lỗi không làm rollback order đã thanh toán. |
| Support/dispute | Buyer/Seller tạo case, đính kèm order/auction/rating và bằng chứng; Support Staff nhận/gán, trao đổi, chuyển trạng thái và resolve; Admin có override. Rating liên quan case được flag và xử lý lại reputation khi case đóng. |
| Notifications | Email/push bật theo config; SMS tắt mặc định. Order/payment transactional notifications không thể opt-out. Transient failure retry tối đa 3; permanent failure không retry; mọi attempt được lưu. |
| Reporting | Reporting Service dựng projection từ domain events, chỉ Admin được truy cập. Báo cáo eventual-consistent và không query trực tiếp DB của service khác. |
| Event/audit | Domain DB thay đổi và outbox record commit cùng transaction. Consumer dedupe event ID; event log/audit log append-only. Event payload không chứa password, token, PAN/CVV hoặc PII không cần thiết. |
| Degraded operation | Khi RabbitMQ down, domain transaction vẫn có thể commit nếu local DB + outbox hoạt động; downstream async được retry sau recovery. Những use case yêu cầu sync decision từ service khác trả `503` hoặc `202` rõ ràng, không giả thành công. |

### 16.1 Architecture Decision Records áp dụng trong repository

- `ADR-001`: NestJS monorepo, deployable app per bounded context, no shared database.
- `ADR-002`: PostgreSQL + Prisma; schema/migrations thuộc từng service.
- `ADR-003`: RabbitMQ, versioned event envelope, transactional outbox/inbox, retry queues và DLQ.
- `ADR-004`: OAuth 2.0 Authorization Code + PKCE, JWT access, rotating refresh, 30-minute idle session.
- `ADR-005`: transactional bid locking, anti-sniping cap 3, persistent auction jobs và exactly-once business settlement qua idempotency/unique constraints.
- `ADR-006`: inventory state invariant, reservations và append-only ledger.
- `ADR-007`: Stripe adapter, webhook signature/dedupe, reconciliation và refund idempotency.
- `ADR-008`: GHN/GHTK adapters, retries, carrier-specific circuit breaker và async shipment creation.
- `ADR-009`: encryption/masking, immutable audit, retention schedule và restore drill.
- `ADR-010`: promotions, verified product reviews, support cases/disputes và admin reporting là các module triển khai thuộc phạm vi Nexus.

## 17. Traceability matrix: bảo đảm không bỏ sót nhóm chức năng SRS

| SRS section | Nghiệp vụ | Module sở hữu | API/worker chính | Event / kiểm soát |
|---|---|---|---|---|
| 3.1.1 | Create/Update/List/Delete/View user, Change password | User Service: Users/Profiles | `/auth/register`, `/me`, `/admin/users*` | User lifecycle events, soft delete, audit |
| 3.1.1 | Create/Update/List/Delete role | User Service: Roles/RBAC | `/admin/roles*` | `UserRoleAssigned`, audit, unique role code |
| 3.1.1 | Login/logout/forgot password | User Service: Auth | `/auth/login`, `/logout`, `/forgot-password`, `/reset-password`, `/refresh` | Session/token validation, attempts, auth events |
| 3.1.2 | Rating & Review | User Service: Ratings; Catalog ProductReviews | transaction rating API; product review API | `UserRated`, one rating per transaction, verified product review |
| 3.1.2 | Score/trust level/transaction summary | User Service: Reputation | reputation APIs + projection worker | `ReputationScoreUpdated`, `TrustLevelChanged` |
| 3.1.2 | Eligibility enforcement | User/Auction/Commerce use cases | pre-bid/create-auction/transaction checks | Feature flag + thresholds |
| 3.1.2 | Penalties/violations/disputes/audit/visibility | User Service: Penalties/SupportCases/Audit | case APIs, penalty/reputation APIs | `ReputationPenaltyApplied`, immutable audit |
| 3.2.1 | Auto add event log/list/detail | Notification Service: EventLogs | consumer + `/admin/event-logs*` | Persist event envelope, newest-first filter/sort |
| 3.2.2 | Message broker health check/fail/recovery | Notification Service: BrokerHealth | scheduled worker + health API | `MessageBrokerUnavailable/Recovered` |
| 3.2.3 | Email/push, event trigger, preferences, retry, history, audit | Notification Service | `/me/notifications`, preferences API, consumers | Notification lifecycle events, retry/DLQ |
| 3.3.1 | Product CRUD/view/list/status/images | Catalog Service: Products | `/products*` | Product events; image max/status/config delete rule |
| 3.3.2 | Category CRUD/view/list/hierarchy | Catalog Service: Categories | `/categories*` | Category events; max depth/delete constraints |
| 3.3.3 | Product search/filter/sort/discovery | Catalog Service: Search/Discovery | `/search/products`, `/discovery/products` | Index/projection; performance targets |
| Scope | Promotions/discount codes | Commerce Service: Promotions/Pricing | `/admin/promotions*`, `/admin/discount-codes*`, `/cart/discount-code` | eligibility, date window, usage caps, redemption ledger |
| Scope | Product ratings/reviews | Catalog Service: ProductReviews | `/products/:id/reviews`, `/admin/products/:id/reviews/*` | verified purchase, uniqueness by order item, moderation/audit |
| Actor Support Staff | Inquiries/complaints/disputes | User Service: SupportCases + Reputation integration | `/support/cases*`, `/me/support/cases*` | case lifecycle, evidence/messages, dispute-linked reputation recalculation |
| Actor Admin | Aggregate reports | Reporting Service: AdminReports | `/admin/reports/*` | event-driven read model, CSV export audit |
| 3.4.1 | Cart lifecycle/guest/cart merge/add/update/remove/pricing/validation | Commerce Service: Carts/Pricing | `/cart*`, merge, expiration worker | Cart events; one active cart; 7-day expiration |
| 3.4.2 | Checkout, payment initiation/confirmation/idempotency | Commerce Service: Checkout/Payments | `/checkout*`, `/payments*`, webhook | `CheckoutStarted`, `OrderPaid`, `OrderPaymentFailed`; provider verify |
| 3.4.2 | Order cancel and refund | Commerce Service: Orders/Refunds | `/orders/:id/cancel`, refund APIs | `OrderCancelled`, refund requested/completed |
| 3.4.3 | Order creation/status/tracking/history/admin/invoice/idempotency/consistency | Commerce Service: Orders/Invoices | `/orders*`, `/admin/orders/:id/status`, internal settlement consumer | Order snapshot/state machine, outbox/idempotency |
| 3.5.1 | Create/configure/lifecycle/visibility/eligibility/cancel/admin cancel/audit | Auction Service: Auctions | `/auctions*`, scheduler | auction lifecycle events, cancellation lock/audit |
| 3.5.2 | Place bid/concurrency/history/outbid/anti-sniping | Auction Service: Bids | `/auctions/:id/bids` | atomic DB update, `BidPlaced`, `Outbid`, event idempotency |
| 3.5.3 | End/winner/fail/settlement/order trigger/payment deadline/penalty/finalize | Auction Service: Settlement | persistent jobs/internal event | unique settlement, `AuctionWon/Failed/Settled/PaymentTimeout` |
| 3.6.1 | SKU+warehouse balances/reservation/expiry/release/warehouse selection/allocation/movements/ledger/pick/pack/event-driven updates/auction reserve/commit | Fulfillment Service: Inventory/Warehouse | internal reservation APIs + workers | inventory events, atomicity, ledger append-only, oversell false |
| 3.6.2 | Orchestration/adapters/shipment/status mapping/quote/carrier selection/create/track/callback/events/retry/circuit-breaker/multi-carrier/metrics/idempotency/async | Fulfillment Service: Shipping | quote/shipment/callback APIs + workers | shipment events, idempotency, carrier-specific circuit breaker |
| 2.6 | All system configurations (57 entries) | Config module per service; common schema | admin config API + env/secret manager | typed config validation, change audit |
| 2.7 | 65 SRS privilege codes plus module privileges for scoped features | User Service RBAC + each service guards | all protected APIs | SRS matrix preserved in §10; added features guarded explicitly |
| 2.8 | All event IDs | Outbox/consumers/Event Log | asynchronous event contracts | Catalog preserved in §9 |
| 4.1 | Boundaries/data ownership/no cross-db access | Architecture/repository setup | APIs/events only | DB credentials/network isolation |
| 4.2 | Versioning/OpenAPI/contract approval | Each NestJS service | `/api/v1`, Swagger/OpenAPI | Compatibility and schema review |
| 4.3 | External config/secret management | Config/deployment | environment/secret manager | no hardcoded secrets |
| 5.1 | SLA/throughput/horizontal scale/high-concurrency bidding | All services, auction critical path | load test + metrics | §14 targets |
| 5.2 | Availability/retries/reconciliation/no notification failure impact | resilience patterns | health/retry/reconcile | outage tests |
| 5.3 | consistency/idempotency/events | DB constraints/outbox/state machines | critical APIs | strong critical-data consistency |
| 5.4 | OAuth/JWT/TLS/RBAC/encryption/PCI | auth/security/provider adapters | guards + provider callbacks | no card/CVV storage |
| 5.5 | logs/metrics/alerts/tracing | observability stack | trace/meter endpoints | INFO/WARN/ERROR, p95/p99, >1% alert |
| 5.6 | clean architecture/DDD/70% coverage/versioning | module structure/CI | unit+contract tests | compatibility maintained |
| 5.7 | CI/CD/Docker/zero downtime/backups/RTO/RPO | DevOps | pipeline/backup restore | 4h RTO/15m RPO |
| 5.8 | retention/audit immutability | storage/audit/event policies | retention/archive jobs | order 5y, auction 3y, logs 90d |

**Traceability:** Thiết kế kiến trúc ở phần này được dùng làm blueprint cho các deployable apps và ownership trong repository; mọi module/function được trace lại tới các mục chức năng, privileges, events, configs và NFR trong SRS v1.0.

---

## 18. Trình tự triển khai khuyến nghị

Trình tự dưới đây là cách giảm rủi ro kỹ thuật; không phải thay đổi phạm vi SRS.

### Phase 0 — nền tảng contract/ADR

- Tạo service boundaries, database ownership, RabbitMQ event envelope, error response, OpenAPI baseline và role/privilege seeds.
- Tạo config registry, event schemas, data classification, retention policy và local Docker Compose.
- Tạo test harness cho outbox/inbox, idempotency và correlation/trace IDs.

### Phase 1 — nền tảng và Identity

- Monorepo, Docker Compose, config validation, structured logs, trace IDs, DB migrations per service.
- Auth/JWT/refresh/logout/reset, users/roles/privileges, audit log, health endpoints.
- RBAC e2e tests và seed Admin/roles an toàn.

### Phase 2 — Catalog

- Category tree, product/SKU, images/status, seller ownership checks, search/filter/sort/discovery.
- Index and load tests tới catalog target; publish product/category events + search projection.

### Phase 3 — Commerce cơ bản

- Cart guest/user/merge/expiry; cart pricing; checkout session; order snapshot/state history.
- Idempotency infrastructure; payment adapter/sandbox + secure webhook; cancellation/refund/reconciliation; invoices.

### Phase 4 — Fulfillment inventory

- Warehouse/SKU balances, reservation state machine, immutable ledger, idempotent reserve/release/commit, expiration worker.
- Integrate Commerce via API/events; test competing reservation and no-oversell.

### Phase 5 — Auction critical path

- Auction create/configure/eligibility, durable scheduling, bid atomicity/concurrency, outbid events, anti-sniping.
- Settlement exactly once, Commerce order trigger, 24h payment deadline, reputation penalty.
- Load/stress/restart tests with many concurrent bids on one auction.

### Phase 6 — Shipping and notifications

- GHN/GHTK adapters, quotes, asynchronous shipment create, callbacks/polling, status map, retry/circuit breakers/metrics.
- Email/push templates, preferences, mandatory transactional sends, retry/DLQ, broker health.

### Phase 7 — hardening and release

- Hoàn thiện promotions, discount codes, product reviews, support/dispute cases và admin aggregate reports.
- Security test, contract test, coverage ≥70%, load/chaos tests, restore drill, rolling deployment rehearsal, runbooks và dashboards.

---

## 19. Seed data, migration và contract bắt buộc

### 19.1 Seed dữ liệu hệ thống

- Seed toàn bộ 65 privilege codes theo SRS và các privilege mở rộng tại §10.3.
- Seed roles `USER`, `BUYER`, `SELLER`, `ADMIN`, `SUPPORT_STAFF`; `USER` có buyer baseline permissions, `BUYER` là persona mua hàng, Seller/Admin/Support được gán theo quản trị.
- Seed đủ 57 system configuration keys với đúng default trong SRS; seed thêm implementation configs ở §11.
- Seed `WH_001` ở trạng thái ACTIVE và đánh dấu default warehouse; không khởi động checkout nếu default warehouse chưa sẵn sàng.
- Seed event schema versions và notification templates cho toàn bộ event dùng trong transactional flows.

### 19.2 Database/migration rules

- Mỗi service sở hữu thư mục `prisma/schema.prisma` và migration riêng; không chạy migration chéo DB.
- Mọi bảng transactional có PK, `createdAt`, `updatedAt` khi phù hợp; các event/audit/ledger tables là append-only.
- Tất cả tiền tệ lưu `Decimal(19,4)` hoặc minor-unit integer theo currency contract; không dùng JavaScript floating point cho giá trị tiền. Tất cả timestamps lưu UTC.
- Mọi uniqueness quan trọng phải nằm trong database constraints, không chỉ trong `if` ở service.
- Migration breaking phải dùng expand/migrate/contract; backward compatibility cho rolling deployment.

### 19.3 API/event contract gates

- Mỗi API phải có OpenAPI operationId, DTO, schema response, documented error codes, privilege mapping và e2e test.
- Mỗi event có JSON schema/version, producer/consumer ownership, idempotency key, retry policy và DLQ/runbook.
- Breaking contract chỉ phát hành qua version mới; consumer phải chấp nhận duplicate delivery và unknown additive fields.

## 20. Definition of Done cho mỗi tính năng

Mỗi API/worker được xem là hoàn tất khi có đầy đủ:

1. DTO validation và OpenAPI request/response/error schema.
2. Authentication + privilege + resource ownership/business eligibility.
3. State transition/rule trong application/domain layer, không chỉ ở UI/controller.
4. Transaction/unique/check constraints thích hợp.
5. Idempotency cho retry-sensitive operation.
6. Audit/event/outbox khi action thuộc danh sách tracking hoặc cần integration.
7. Structured log/trace/metrics và không log secret/PII không cần thiết.
8. Unit + integration + e2e/contract tests tùy loại; regression case cho lỗi đã biết.
9. Migration/backward compatibility và rollback/compensation notes.
10. Failure mode documented: duplicate event, dependency timeout, broker down, stale state, retry exhausted.
11. Permission matrix cập nhật và trace tới SRS.
12. Với external integrations: sandbox test, signature/authentication, timeout, retry, circuit breaker, reconciliation procedure.

---

## 21. Kết luận thiết kế

Thiết kế backend dùng NestJS theo bounded context gồm User/Identity, Notification, Catalog, Commerce, Auction, Fulfillment và Reporting Service, cộng API Gateway/BFF. Mỗi service giữ database riêng; REST/OpenAPI phục vụ request-response; versioned events, outbox/inbox và retry phục vụ tích hợp bất đồng bộ. Dữ liệu critical (orders/payments/bids/settlement/inventory) phải được bảo vệ bằng transaction, constraints và idempotency; Redis/cache không được thay thế nguồn dữ liệu bền vững.

Tài liệu này là baseline để triển khai backend: đã có service boundaries, module map, data ownership, API contracts, state machines, RBAC, config registry, event catalogue, consistency/idempotency, security, observability, deployment và traceability. Khi code, mỗi endpoint/worker phải được tạo cùng DTO, OpenAPI, migration, privilege guard, audit/event và test tương ứng; SRS v1.0 vẫn là nguồn yêu cầu gốc.
