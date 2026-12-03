# Hướng Dẫn Cấu Hình, Khởi Chạy & Vận Hành Reporting Service

Tài liệu này hướng dẫn chi tiết cách cài đặt, cấu hình cơ sở dữ liệu và vận hành **Reporting Service** trong hệ thống **Nexus E-Commerce**, bao gồm 4 task nghiệp vụ trọng tâm:
1. **[NEX-REP-01] Khởi tạo Reporting DB và event projection consumer (Ticket NEB-59, Phase 6)**
2. **[NEX-REP-02] Xây các KPI projection và freshness monitoring (Ticket NEB-60, Phase 6)**
3. **[NEX-REP-03] Admin reporting endpoints và report access control (Ticket NEB-61, Phase 6)**
4. **[NEX-REP-04] CSV report export async có giới hạn và audit (Ticket NEB-62, Phase 7)**

---

## 1. Tổng Quan Kiến Trúc & Các Task Triển Khai

### A. Task [NEX-REP-01] (NEB-59 - Phase 6 - 3 SP)
- **Mục tiêu:** Tạo database chỉ đọc/read-model của Reporting và quản lý tiến độ consume sự kiện stream độc lập.
- **Acceptance Criteria (AC):**
  1. **Schema hoàn chỉnh:** Có `projection_offsets`, `daily_metrics` và `report_export_jobs` theo logical model.
  2. **Atomic Consumer & Deduplication:** Consumer ghi `processed_events` và `projection_offsets` nguyên tử theo chính sách `AT_LEAST_ONCE`; replay không tạo số liệu trùng.
  3. **Độc lập kiến trúc (Read Model Boundary):** Reporting chỉ tiêu thụ event và đọc/ghi read model do nó sở hữu (`reporting` schema); tuyệt đối không truy vấn DB của các service nghiệp vụ (`commerce`, `identity`, `catalog`,...).
  4. **Kiểm thử tự động:** Có test duplicate event, out-of-order event, consumer restart (resume from checkpoint), và replay rebuild.

### B. Task [NEX-REP-02] (NEB-60 - Phase 6 - 5 SP)
- **Mục tiêu:** Tổng hợp các số liệu KPI kinh doanh thời gian thực qua domain events.
- **Acceptance Criteria (AC):**
  1. **Projections toàn diện:** GMV/Paid amount, Order counts & trạng thái, Payments/Refunds, Users new/active, Active products catalog, Auctions/Bids, Deliveries.
  2. **Định nghĩa chuẩn xác:** Timezone (`Asia/Ho_Chi_Minh`), Date Window (`DAILY` / `ALL_TIME`), Currency (`VND`), Dimensions (`OVERALL`, `SHOP`), Idempotent deduplication và Reversal handling.
  3. **Freshness Monitoring & Eventual Consistency SLA:** Lag tracking, SLA P99 < 5s, freshness window 300s.
  4. **Kiểm thử fixtures:** 100% tests đối chiếu kịch bản fixture mẫu gồm payment failed, refund, order cancelled và replay duplicate.

### C. Task [NEX-REP-03] (NEB-61 - Phase 6 - 3 SP)
- **Mục tiêu:** Cung cấp overview/detail APIs chỉ Admin có privilege `REPORT.VIEW`.
- **Acceptance Criteria (AC):**
  1. **Endpoint hoàn chỉnh:** Có date range (`fromDate`, `toDate`), status/dimension filters allow-list, pagination (`page`, `limit`), và tài liệu OpenAPI / Swagger.
  2. **Phân quyền & Bảo mật (Access Control & PII Masking):** Enforce privilege `REPORT.VIEW` hoặc role `ADMIN` trong service (trả về `401 Unauthorized` nếu thiếu/sai token, `403 Forbidden` nếu thiếu privilege). Tự động tổng hợp và che giấu (mask) dữ liệu cá nhân (email `c***p@domain.com`, user id `usr-***001`).
  3. **Độc lập Read-Model:** Tất cả câu lệnh truy vấn chỉ chạy trên Reporting DB / read models (`daily_metrics`, `kpi_projections`, `processed_events`); tuyệt đối không join trực tiếp sang database các service khác.
  4. **Kiểm thử đa chiều:** Có unit tests kiểm tra 401/403, date range invalid (`fromDate > toDate`, sai định dạng), giới hạn cửa sổ ngày lớn (Large range cap tối đa 90 ngày: `DATE_RANGE_EXCEEDS_CAP`), và độ chính xác số học `BIGINT`.

### D. Task [NEX-REP-04] (NEB-62 - Phase 7 - 3 SP)
- **Mục tiêu:** Cho phép xuất báo cáo CSV có kiểm soát, xử lý bất đồng bộ, bảo vệ PII, tạo link tải có chữ ký điện tử (Signed URL) và ghi vết kiểm toán (Audit Logging).
- **Acceptance Criteria (AC):**
  1. **Export Job đầy đủ thông tin & Xử lý Async:** Quản lý `requested_by` (requestor), `parameters` (filters), `status` (`PENDING`, `PROCESSING`, `COMPLETED`, `FAILED`), `storage_ref` (`storageRef`), `row_count` (`rowCount`), timestamps (`created_at`, `started_at`, `completed_at`, `expires_at`). Xử lý async qua background worker khi dataset lớn.
  2. **Ràng buộc an toàn & Signed URL có hạn:** Enforce quyền `REPORT.VIEW`, giới hạn cửa sổ ngày tối đa 90 ngày, giới hạn số dòng tối đa 50,000 dòng (`ROW_LIMIT_EXCEEDED`), tự động che giấu PII trong nội dung CSV, tạo link download có chữ ký điện tử với thời gian sống có hạn (TTL 15 phút: `DOWNLOAD_LINK_EXPIRED`).
  3. **Ghi Audit đầy đủ & Bảo mật dữ liệu:** Lưu vết kiểm toán vào bảng `reporting.report_export_audits` (ghi nhận ai xuất report, loại report, filter/range và số dòng). **Tuyệt đối KHÔNG log raw CSV hoặc sensitive credentials vào audit log**.
  4. **Kiểm thử tự động:** Có unit tests kiểm tra max row limit (50,000 cap), date range limit (90 days cap), unauthorized user (401/403), job retry (tối đa 3 lần) & failure handling, và URL expiry.

---

## 2. Cấu Hình Biến Môi Trường (`.env`)

Tại file `.env` ở thư mục gốc `nexus_ecommerce_backend/`:

```dotenv
# Cổng chạy Reporting Service
REPORTING_PORT=3107

# Kết nối cơ sở dữ liệu PostgreSQL cho Reporting (schema: reporting)
REPORTING_DATABASE_URL=postgresql://postgres:<your-password>@localhost:5432/nexus_manual_reporting

# Khóa bí mật JWT để giải mã và xác thực chữ ký token từ Identity Service
JWT_SECRET=GENERATE_A_RANDOM_SECRET_AT_LEAST_32_CHARACTERS

# Cấu hình chuẩn mặc định cho metric
DEFAULT_TIMEZONE=Asia/Ho_Chi_Minh
DEFAULT_CURRENCY=VND

# Cấu hình CORS
CORS_ORIGIN=http://localhost:3001,http://localhost:5173,http://localhost:3000
```

---

## 3. Khởi Tạo Cơ Sở Dữ Liệu & Migrations

Reporting Service quản lý database `nexus_manual_reporting` và schema riêng biệt `reporting`.

```bash
# Setup toàn bộ DB & chạy tất cả migrations:
npm run reporting:setup

# Hoặc chỉ chạy file SQL migrations:
npm run reporting:migrate
```

### Các bảng dữ liệu chính trong schema `reporting`:
1. `reporting.processed_events`: Bảng lưu vết `event_id` cùng timestamp để đảm bảo tính **Idempotent (Chống duplicate/replay)**.
2. `reporting.projection_offsets`: Quản lý checkpoint vị trí stream (`consumer_group`, `topic_or_stream`, `partition_id`, `last_processed_offset`, `committed_at`).
3. `reporting.kpi_projections`: Lưu trữ bản tổng hợp KPI theo cặp khóa `(date_window, timezone, currency, dimension_type, dimension_value)`. Tất cả số tiền là `BIGINT` VND.
4. `reporting.daily_metrics`: Read-model tổng hợp theo lịch ngày (`metric_date`, `timezone`, `dimension_type`, `dimension_value`) phục vụ truy vấn báo cáo ngày siêu nhanh.
5. `reporting.freshness_monitoring`: Lưu trữ độ trễ lag, số lượng duplicate/reversals và trạng thái tươi mới (`FRESH` / `STALE`).
6. `reporting.report_export_jobs`: Quản lý tác vụ xuất báo cáo bất đồng bộ (`id`, `job_type`, `status`, `storage_ref`, `download_token`, `expires_at`, `row_count`, `retry_count`, `max_retries`).
7. `reporting.report_export_audits`: Lưu vết kiểm toán cho mọi thao tác yêu cầu xuất và tải báo cáo (`id`, `export_job_id`, `actor_id`, `actor_email`, `action`, `report_type`, `filters`, `row_count`, `created_at`).

---

## 4. Các Lệnh Khởi Động & Kiểm Thử

```bash
# 1. Chạy chế độ development (tự động setup DB + watch code):
npm run start:reporting:dev

# 2. Build service:
npm run build:reporting

# 3. Chạy test suite của reporting service:
npx vitest run apps/reporting-service

# 4. Chạy toàn bộ test suites trong monorepo:
npm test
```

---

## 5. Danh Sách Endpoints & Tài Liệu API (Swagger)

Khi service khởi động tại cổng `3107`:
- **Swagger UI:** [http://localhost:3107/api/docs](http://localhost:3107/api/docs)

### Chi tiết các API:

#### A. CSV Report Export Jobs (Async & Signed URLs - NEX-REP-04)
| Phương thức | Endpoint | Yêu cầu quyền | Mô tả |
| :--- | :--- | :---: | :--- |
| `POST` | `/reports/exports` | `REPORT.VIEW` / `ADMIN` | Đưa yêu cầu xuất báo cáo vào hàng đợi xử lý async. Enforce giới hạn tối đa 50,000 dòng và cap 90 ngày. Ghi nhận audit `EXPORT_REQUESTED`. |
| `GET` | `/reports/exports` | `REPORT.VIEW` / `ADMIN` | Danh sách các tác vụ xuất báo cáo kèm trạng thái (`PENDING`, `PROCESSING`, `COMPLETED`, `FAILED`). |
| `GET` | `/reports/exports/:id` | `REPORT.VIEW` / `ADMIN` | Chi tiết tiến độ, `storageRef`, `rowCount` và signed URL tải file. |
| `GET` | `/reports/exports/:id/download` | Public (Signed Token) | Tải file CSV đính kèm (`?token=<signedToken>`). Kiểm tra chữ ký và hạn sử dụng (15 phút TTL), tự động mask PII, ghi audit `EXPORT_DOWNLOADED`. |

#### B. Admin Reporting & Access Control (NEX-REP-03)
| Phương thức | Endpoint | Yêu cầu quyền | Mô tả |
| :--- | :--- | :---: | :--- |
| `GET` | `/admin/reports/overview` | `REPORT.VIEW` / `ADMIN` | Báo cáo KPI tổng quan (GMV, doanh thu, thanh toán, hoàn tiền, người dùng, đấu giá, vận chuyển) với độ chính xác `BIGINT`. |
| `GET` | `/admin/reports/daily` | `REPORT.VIEW` / `ADMIN` | Báo cáo chi tiết theo ngày có phân trang (`page`, `limit`), lọc theo `fromDate`, `toDate` (cap 90 ngày) và `dimensionType`. |
| `GET` | `/admin/reports/events` | `REPORT.VIEW` / `ADMIN` | Nhật ký sự kiện kiểm toán có phân trang (đã tự động che giấu email và User ID). |

#### C. KPI Projections & Freshness Monitoring (NEX-REP-02)
| Phương thức | Endpoint | Mô tả |
| :--- | :--- | :--- |
| `GET` | `/reports/kpis` | Lấy dữ liệu KPI tổng hợp theo `window`, `date`, `timezone`, `currency`, `dimensionType`, `dimensionValue`. |
| `GET` | `/reports/freshness` | Lấy thông tin độ trễ (lagSeconds), số event đã xử lý, duplicate count và Eventual Consistency SLA. |
| `POST` | `/reports/events/ingest` | Đẩy 1 domain event vào pipeline xử lý. |
| `POST` | `/reports/events/batch` | Đẩy hàng loạt domain events theo thứ tự thời gian. |

#### D. Event Projection Consumer & Offsets (NEX-REP-01)
| Phương thức | Endpoint | Mô tả |
| :--- | :--- | :--- |
| `POST` | `/reports/consumer/consume` | Consume stream event kèm offset với cam kết ghi nhận nguyên tử (Atomic Commit Policy). |
| `POST` | `/reports/consumer/consume-batch` | Consume lô stream events theo thứ tự offset. |
| `GET` | `/reports/consumer/offsets` | Lấy danh sách offset và checkpoint hiện tại của các consumer groups. |
| `POST` | `/reports/consumer/restart` | Mô phỏng restart consumer, đọc lại checkpoint từ DB để tiếp tục xử lý. |
| `POST` | `/reports/consumer/rebuild` | Kích hoạt replay rebuild: làm mới read models và replay toàn bộ event log. |

---

## 6. Chính Sách Vận Hành Cốt Lõi

1. **Kiểm Soát Xuất File Bất Đồng Bộ (Async Export Controls):** Khi xuất báo cáo với khối lượng dữ liệu lớn, job được tạo ở trạng thái `PENDING` và chuyển sang `PROCESSING` thông qua async background worker. Số dòng tối đa cho mỗi file được giới hạn ở ngưỡng **50,000 dòng** (`ROW_LIMIT_EXCEEDED`) và khoảng thời gian giới hạn **90 ngày** (`DATE_RANGE_EXCEEDS_CAP`) nhằm ngăn chặn nguy cơ cạn kiệt tài nguyên (OOM/DDoS).
2. **Cơ Chế Signed URL & Thời Gian Sống Hạn Định:** Link tải file được bảo vệ bằng token ngẫu nhiên mã hóa mạnh (`download_token`) và thời gian sống giới hạn 15 phút (`expires_at`). Sau thời gian này, link tự động vô hiệu hóa (`DOWNLOAD_LINK_EXPIRED`), đảm bảo an toàn nếu link tải bị rò rỉ.
3. **Audit Logging & Bảo Mật Dữ Liệu:** Mọi hành vi yêu cầu xuất (`EXPORT_REQUESTED`) và tải file (`EXPORT_DOWNLOADED`) đều được lưu trữ không thể xóa trong bảng `report_export_audits`. Các tham số lọc được làm sạch để **tuyệt đối không lưu mật khẩu, token hay nội dung raw CSV** vào log kiểm toán.
4. **Phân Quyền & Bảo Mật (Access Control):** Các endpoint quản trị (`/admin/reports/*`, `POST /reports/exports`) được bảo vệ nghiêm ngặt bằng `JwtAuthGuard` và `PrivilegeGuard`. Chỉ những tài khoản có privilege `REPORT.VIEW` hoặc role `ADMIN` mới được phép truy cập. Mọi thông tin nhạy cảm của khách hàng (email, user id) đều được mask trước khi trả về.
5. **Độ Chính Xác Số Học (Numeric Accuracy):** Toàn bộ các phép tính tổng tiền tệ và số liệu tài chính được tính toán nguyên vẹn bằng kiểu dữ liệu `BIGINT` dạng chuỗi số nguyên VND, hoàn toàn triệt tiêu các lỗi làm tròn dấu phẩy động IEEE 754.
6. **Atomic Offset Commit (`AT_LEAST_ONCE`):** Cả việc ghi `processed_events`, cập nhật `kpi_projections`, `daily_metrics` và bump `projection_offsets` đều gói trọn trong 1 database transaction duy nhất.
7. **Replay & Idempotency:** Mọi sự kiện trùng lặp (`event_id` đã có trong store hoặc offset cũ) đều bị từ chối áp dụng, không làm tăng gấp đôi số liệu doanh thu/đơn hàng.
