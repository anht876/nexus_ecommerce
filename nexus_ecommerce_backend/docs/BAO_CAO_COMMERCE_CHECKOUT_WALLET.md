# Báo cáo hoàn thành Commerce Checkout và Wallet

- **Dự án:** Nexus E-Commerce
- **Ngày:** 22/11/2026
- **Phạm vi:** Checkout theo các dòng giỏ hàng được chọn, xử lý webhook thanh toán, API ví và hướng dẫn kiểm thử PayOS.

## 1. Tóm tắt

Đã hoàn thành các thay đổi Commerce được yêu cầu. Quote và xác nhận checkout chỉ xử lý các dòng giỏ hàng được khách chọn; webhook chỉ xóa các dòng đã thanh toán thành công. Đã bổ sung API số dư và nạp ví, cùng hướng dẫn cấu hình PayOS sandbox và webhook local.

## 2. Thay đổi đã thực hiện

### 2.1 Quote và xác nhận checkout theo lựa chọn

- `POST /checkout/quote` yêu cầu `selectedCartItemIds` không rỗng; các ID phải là UUID hợp lệ và thuộc giỏ hàng đang hoạt động của người dùng.
- Commerce chỉ lấy giá Catalog, tính subtotal/khuyến mãi và lưu snapshot cho các dòng được chọn.
- `Idempotency-Key` được gắn với lựa chọn sản phẩm và mã khuyến mãi; dùng lại key với payload khác sẽ bị từ chối.
- Xác nhận checkout kiểm tra và giữ tồn kho cho đúng các dòng trong snapshot quote.
- Frontend truyền các ID dòng giỏ đã chọn; không gửi giá hoặc tổng tiền do client tự tính.

### 2.2 Xóa giỏ sau thanh toán thành công

- Webhook thành công cập nhật trạng thái thanh toán/đơn hàng và xóa các dòng giỏ tương ứng trong giao dịch xử lý.
- Các dòng không được chọn vẫn còn trong giỏ.
- Sự kiện webhook trùng lặp không áp dụng lại thay đổi.

### 2.3 API ví

- `GET /me/wallet`: trả số dư khả dụng, số dư đang giữ và mã tiền tệ của người dùng đăng nhập.
- `POST /wallet/top-up-intents`: nhận số tiền VND dạng chuỗi và `Idempotency-Key`, tạo intent thanh toán và trả payment URL do provider cung cấp.
- Số dư chỉ được ghi có sau webhook thành công đã xác minh. Ghi có và ledger được xử lý idempotent để webhook gửi lại không cộng tiền lần nữa.
- Thêm migration `013_wallet_ledger.sql` và `014_wallet_top_up_intents.sql`.

### 2.4 PayOS và hướng dẫn cho Frontend

- Frontend chỉ cần sử dụng `paymentUrl`; PayOS API key và checksum key chỉ cấu hình ở backend.
- Hướng dẫn cấu hình sandbox, HTTPS tunnel và kiểm thử checkout/nạp ví được ghi tại [commerce-payos-local-testing.md](./commerce-payos-local-testing.md).
- Sandbox credentials không có trong repository và không được tạo hoặc gửi trong báo cáo. Chủ tài khoản PayOS cần lấy credentials từ dashboard và chia sẻ cho backend qua kênh quản lý secret được phê duyệt.

## 3. Kiểm thử và xác minh

- Commerce checkout/payment/wallet và Gateway: **14 test files, 102 tests passed**.
- `npm run build:commerce`: thành công.
- `npm run build:gateway`: thành công.
- Frontend `npm run typecheck`: thành công.
- Frontend `npm run build`: thành công.
- `git diff --check`: không phát hiện lỗi whitespace.

Các kiểm thử trên xác minh code và build; chưa thực hiện giao dịch PayOS sandbox end-to-end vì cần credentials và webhook HTTPS có thể truy cập từ PayOS.

## 4. Việc cần làm trước khi chạy sandbox/triển khai

1. Cấu hình `PAYMENT_PROVIDER=payos` cùng `PAYOS_CLIENT_ID`, `PAYOS_API_KEY`, `PAYOS_CHECKSUM_KEY` ở môi trường backend; không đưa secrets vào frontend hoặc source control.
2. Đăng ký webhook HTTPS trỏ đến `/api/v1/payments/webhooks/payos` qua Gateway (hoặc URL tunnel ánh xạ trực tiếp đến Commerce).
3. Chạy `npm run commerce:migrate` trong môi trường đã cấu hình database để áp dụng migrations mới.
4. Chạy thử checkout và nạp ví sandbox, xác minh trạng thái thanh toán, cart còn lại và số dư chỉ thay đổi sau webhook thành công.

## 5. Tài liệu liên quan

- [Hướng dẫn cấu hình và test PayOS local](./commerce-payos-local-testing.md)
- [Commerce database và API contract](./commerce-database.md)
- [Báo cáo các nhiệm vụ Frontend còn cần hoàn thành](./BAO_CAO_NHIEM_VU_FRONTEND.md)
