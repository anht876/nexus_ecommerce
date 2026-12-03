# Báo cáo bàn giao Commerce và Reporting

- **Dự án:** Nexus E-Commerce
- **Ngày:** 22/11/2026
- **Đối tượng:** Frontend, Commerce, Reporting, Catalog, Fulfillment và vận hành
**Mục tiêu:** Ghi nhận phần đã hoàn thành, phần đang bị chặn và các việc cần làm tiếp theo.

## 1. Tóm tắt trạng thái

| Nhóm | Trạng thái | Ghi chú |
|---|---|---|
| Commerce checkout theo món đã chọn | Hoàn thành | Quote, xác nhận và giữ tồn kho chỉ xử lý các cart line được chọn. |
| Xóa cart sau thanh toán thành công | Hoàn thành | Webhook xóa các dòng đã mua, không xóa dòng chưa chọn. |
| Commerce Wallet APIs | Hoàn thành phía backend | Đã thêm đọc số dư và tạo top-up intent; FE chưa có UI tích hợp. |
| PayOS sandbox E2E | Chờ cấu hình | Chưa có credentials và webhook HTTPS được cấu hình. |
| Reporting export status | Hoàn thành | Có method thật, giới hạn theo chủ sở hữu; không còn gọi hàm không tồn tại. |
| Seller export download | Hoàn thành trong Reporting | Có route kiểm tra chủ sở hữu và signed token; Gateway hiện dùng route download signed chung trong `file_url`. |
| Seller inventory số liệu thật | Bị chặn | Reporting hiện trả 503 thay cho số giả; cần API seller-scoped từ Catalog/Fulfillment. |

## 2. Commerce đã hoàn thành

### COM-01 — Checkout chỉ tính các món được chọn

- `POST /checkout/quote` bắt buộc nhận `selectedCartItemIds` không rỗng, hợp lệ và thuộc cart đang hoạt động của người dùng.
- Commerce chỉ lấy giá hiện tại từ Catalog, tính subtotal/khuyến mãi và lưu snapshot cho các dòng đã chọn.
- Idempotency hash bao gồm selection và promotion; dùng lại key với payload khác bị từ chối.
- Confirm checkout chỉ kiểm tra cart, giá và giữ tồn kho cho các dòng trong quote.
- Frontend Checkout hiện gửi IDs từ selection state; người dùng không gửi giá/tổng tiền do client tự tính.

### COM-02 — Dọn cart sau thanh toán

- Webhook thanh toán thành công xóa các cart line tương ứng với checkout đã thanh toán.
- Cart line không được chọn vẫn được giữ lại.
- Webhook trùng được xử lý idempotent.

### COM-03 — Wallet APIs và nạp tiền

- `GET /me/wallet`: trả số dư khả dụng, số dư đang giữ và currency.
- `POST /wallet/top-up-intents`: nhận amount VND dạng chuỗi cùng `Idempotency-Key`, tạo payment intent và trả payment URL.
- Wallet chỉ được cộng sau webhook success đã xác minh; ledger và top-up intent chống cộng trùng.
- Đã thêm migration `013_wallet_ledger.sql` và `014_wallet_top_up_intents.sql`.

### COM-04 — PayOS handoff

- FE dùng `paymentUrl`; PayOS API/checksum secrets chỉ cấu hình ở backend.
- Không có sandbox key trong repository. Merchant/Backend owner cần lấy credentials từ PayOS dashboard và chia sẻ qua secret channel được duyệt.
- Hướng dẫn tunnel/webhook/test checkout và top-up: [commerce-payos-local-testing.md](./commerce-payos-local-testing.md).

## 3. Reporting đã hoàn thành và giới hạn hiện tại

### REP-01 — Sửa export status

- `GET /seller/reports/exports/:id` gọi `ReportExportService.getExportStatus()` đã được triển khai.
- Truy vấn status theo cả export ID và `requested_by`; export của Seller khác trả 404.
- Response không trả trực tiếp `download_token`; khi job hoàn thành trả signed download URL.

### REP-02 — Tải export Seller

- Đã thêm `GET /seller/reports/exports/:id/download?token=...` trong Reporting.
- Kiểm tra Seller đăng nhập, quyền sở hữu export, trạng thái hoàn thành, signed token và hạn token; ghi audit khi tải thành công.
- Nội dung export `ORDERS_SUMMARY` của Seller chỉ truy vấn dimension `SHOP` với `dimension_value` là Seller hiện tại, không xuất toàn bộ event của hệ thống.
- `file_url` hiện trỏ đến route download signed chung `/reports/exports/:id/download`; route tải riêng `/seller/.../download` chưa được thêm policy ở Gateway.
- Artifact hiện được giữ trong memory của Reporting process. Sau khi process restart hoặc request sang instance khác, file có thể không còn; API trả `EXPORT_ARTIFACT_NOT_AVAILABLE` thay vì trả file rỗng.

### REP-03 — Inventory Seller

- Đã loại bỏ số giả `10/8/2/0`.
- Hiện `GET /seller/reports/inventory` trả HTTP 503 với code `SELLER_INVENTORY_SOURCE_UNAVAILABLE`, theo quyết định giữ phạm vi chỉ sửa Reporting.
- Reporting DB hiện không có tồn kho; Fulfillment chưa cung cấp endpoint seller-scoped có thể gọi từ Reporting. Không nên thay 503 bằng dữ liệu giả hoặc đọc trực tiếp database của service khác.

## 4. Việc Frontend cần làm

| ID | Ưu tiên | Công việc | Phụ thuộc/tiêu chí hoàn thành |
|---|---|---|---|
| FE-01 | Cao | Tích hợp `GET /me/wallet` và `POST /wallet/top-up-intents`. | Gửi amount dạng chuỗi và Idempotency-Key; chuyển hướng theo `paymentUrl`; chỉ cập nhật số dư sau khi backend xác nhận webhook. |
| FE-02 | Cao | Hoàn thiện Seller export UI: tạo export, polling status, tải file, hiển thị pending/failed/expired. | Dùng URL backend trả về; không ghép URL hoặc token thủ công. |
| FE-03 | Cao, blocked | Tích hợp báo cáo tồn kho Seller. | Chờ REP-03 có API seller-scoped; hiện phải hiển thị trạng thái chưa khả dụng/503, không render số cố định. |
| FE-04 | Cao | Kiểm thử checkout chọn một phần cart. | Chọn/bỏ chọn nhiều dòng; chỉ dòng được chọn vào quote/order; thanh toán thành công chỉ xóa dòng đã mua. |
| FE-05 | Cao | Chạy PayOS sandbox E2E. | Cấu hình sandbox backend và webhook HTTPS; UI không được coi redirect return là bằng chứng thanh toán thành công. |
| FE-06 | Trung bình | Hoàn thiện trải nghiệm xem/tải hóa đơn và kiểm thử Seller reports. | Xác nhận route/quyền; xử lý rỗng, lỗi, loading và hóa đơn chưa sẵn sàng. |
| FE-07 | Trung bình | Đặt cọc đấu giá từ ví. | Đang chờ API/contract tạo, giữ và hoàn cọc; không tự trừ/cộng số dư ở FE. |

## 5. Việc các Service/Platform cần làm

| ID | Owner | Ưu tiên | Công việc |
|---|---|---|---|
| SVC-01 | Catalog + Fulfillment | Cao, chặn FE-03 | Thiết kế API seller-scoped: Catalog xác định SKU thuộc Seller hiện tại; Fulfillment trả tồn thực theo SKU/warehouse, gồm available/reserved và thời điểm cập nhật. Không tin sellerId/SKU IDs tùy ý từ client. Sau khi API và quyền service-to-service được thống nhất, Reporting mới tích hợp được. |
| SVC-02 | Reporting | Cao | Sau khi SVC-01 sẵn sàng, thay 503 bằng client gọi API, có timeout, xác thực, kiểm tra response và lỗi upstream rõ ràng. Chốt định nghĩa low-stock threshold trước khi phân loại. |
| SVC-03 | Platform/Gateway | Trung bình | Nếu FE cần gọi route riêng `GET /seller/reports/exports/:id/download`, thêm policy SELLER tương ứng vào Gateway. Tạm thời dùng signed `file_url` route chung đã được hỗ trợ. |
| SVC-04 | Reporting/Platform | Cao trước production | Thay `artifactStorage` in-memory bằng object/durable storage dùng chung giữa instances; kiểm thử tải lại sau restart, hết hạn và quyền truy cập. |
| SVC-05 | Reporting + Commerce | Trung bình | Xác nhận event/projection có đủ `shopId` để `ORDERS_SUMMARY` theo dimension SHOP có dữ liệu đúng; bổ sung/backfill projection nếu thiếu. |
| SVC-06 | Commerce/DB owner | Cao trước chạy thật | Chạy migrations 013/014 ở môi trường mục tiêu và kiểm tra trạng thái schema. |
| SVC-07 | Merchant/Backend/DevOps | Cao trước PayOS E2E | Cấu hình PayOS sandbox secrets ở backend secret store; tạo HTTPS tunnel/webhook, xác minh signature và chạy checkout/top-up thử. Không đưa key cho FE. |

## 6. Xác minh đã chạy

- Commerce/Gateway: **14 test files, 102 tests passed**.
- Commerce và Gateway builds: thành công.
- Frontend typecheck và production build: thành công.
- Reporting: **8 test files, 48 tests passed**.
- Reporting build: thành công.
- `git diff --check`: thành công.
- Chưa xác minh giao dịch PayOS sandbox thật; cần secrets và webhook public HTTPS.

## 7. Tham khảo

- [Báo cáo Frontend chi tiết](./BAO_CAO_NHIEM_VU_FRONTEND.md)
- [Báo cáo Commerce Checkout và Wallet](./BAO_CAO_COMMERCE_CHECKOUT_WALLET.md)
- [Commerce API/database contract](./commerce-database.md)
- [Reporting Service guide](./reporting-service-guide.md)
- [PayOS local testing](./commerce-payos-local-testing.md)
