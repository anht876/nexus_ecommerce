# Báo cáo nhiệm vụ Frontend cần hoàn thành

**Dự án:** Nexus E-Commerce
**Ngày rà soát:** 22/11/2026
**Phạm vi:** Đối chiếu source frontend hiện có với các API/luồng backend liên quan.
**Lưu ý:** Tài liệu này chỉ ghi nhận và đề xuất việc cho Frontend owner; không thay đổi source frontend.

## 1. Tóm tắt hiện trạng

Frontend đã có một số phần tích hợp sẵn:

- Checkout chọn PayOS, tạo quote/đơn/payment intent, rồi chuyển khách hàng sang `paymentUrl`.
- Trang kết quả thanh toán đọc trạng thái đơn hàng và cho phép thử kiểm tra lại.
- Seller Center có màn danh sách/chi tiết đơn hàng, bộ lọc, phân trang, trạng thái thanh toán và thông tin hóa đơn.
- Seller Center có dashboard và báo cáo doanh thu, trạng thái đơn hàng, ID sản phẩm và hiệu quả đấu giá.
- Dialog đặt cọc đấu giá có giao diện hiển thị số dư/khoản thiếu và ghi nhãn PayOS.

Các phần còn thiếu hoặc cần xác nhận:

- Báo cáo tồn kho và xuất báo cáo đang là placeholder trên giao diện; chưa có gọi API tương ứng ở frontend.
- Backend đã có API đọc số dư và tạo intent nạp ví; frontend chưa kết nối. API đặt/hoàn cọc đấu giá vẫn chưa có contract hoàn chỉnh.
- Chưa có giao diện tải hóa đơn trong các màn đã rà soát.
- Chưa xác nhận được checkout PayOS end-to-end; cần cấu hình sandbox credentials ở backend và webhook HTTPS local theo [hướng dẫn test PayOS](./commerce-payos-local-testing.md).

## 2. Nhiệm vụ Frontend

### FE-01 — Tích hợp báo cáo tồn kho Seller

**Ưu tiên:** Cao khi backend xác nhận endpoint và dữ liệu đã sẵn sàng
**Hiện trạng:** `SellerReportsView` hiển thị thông báo chưa khả dụng; `sellerReportApi` và `useSellerReports` chưa gọi API tồn kho.

**Cần làm:**

- Chốt với backend owner response contract cho tồn kho, ngưỡng cảnh báo thấp và đơn vị đo.
- Bổ sung API client/type/hook cần thiết.
- Hiển thị số lượng tồn kho và cảnh báo tồn thấp; xử lý loading, lỗi và trường hợp không có dữ liệu.
- Không hiển thị dữ liệu giả hoặc coi số cố định từ backend là số liệu thực.

**Tiêu chí nghiệm thu:** Dữ liệu hiển thị khớp API của Seller hiện tại; trạng thái lỗi và rỗng được thể hiện rõ.

### FE-02 — Tích hợp xuất báo cáo Seller

**Ưu tiên:** Cao khi backend xác nhận contract xuất/tải
**Hiện trạng:** Giao diện có placeholder; chưa có API client cho tạo export, kiểm tra trạng thái hoặc tải file.

**Cần làm:**

- Chốt contract tạo export, trạng thái xử lý, thời hạn file và cách tải file với backend owner.
- Thêm thao tác chọn/tạo báo cáo, trạng thái đang xử lý/thành công/thất bại và nút tải khi file sẵn sàng.
- Ngăn gửi lặp ngoài ý muốn; xử lý timeout, lỗi API và file hết hạn.
- Chỉ tải từ URL/API do backend cung cấp; không tự đoán URL hoặc bỏ qua xác thực.

**Tiêu chí nghiệm thu:** Người dùng Seller có thể tạo, theo dõi và tải export thành công; lỗi không bị hiển thị như thành công.

### FE-03 — Hoàn thiện nạp tiền và đặt cọc đấu giá qua PayOS

**Ưu tiên:** Cao cho nạp ví; đặt cọc đấu giá còn chặn bởi backend
**Hiện trạng:** Backend đã cung cấp `GET /me/wallet` và `POST /wallet/top-up-intents`; contract nằm trong [Commerce API docs](./commerce-database.md). `AuctionDepositDialog` vẫn chỉ nhận số dư/khoản tiền và callback `onConfirm`; API đặt/hoàn cọc chưa đầy đủ.

**Cần làm cho nạp ví:**

- Tải số dư từ `GET /me/wallet`; tạo intent với amount dạng chuỗi VND và `Idempotency-Key`.
- Chuyển khách sang `paymentUrl` do API trả về; sau khi quay lại, tải lại số dư từ backend.
- Chỉ hiển thị nạp tiền thành công khi số dư/trạng thái do backend xác nhận sau webhook; không tự cộng số dư trên frontend.
- Không đặt `PAYOS_API_KEY` hoặc `PAYOS_CHECKSUM_KEY` trong frontend. FE chỉ dùng `paymentUrl`; cấu hình và kiểm thử webhook xem [hướng dẫn PayOS local](./commerce-payos-local-testing.md).

**Còn chặn cho đặt cọc đấu giá:** Chờ backend cung cấp API tạo/ghi nhận/hoàn cọc và contract số dư liên quan.

**Tiêu chí nghiệm thu:** Nạp tiền thành công/thất bại/chờ xử lý phản ánh đúng trạng thái backend; đặt cọc chỉ hoàn tất sau khi có API backend xác nhận và không thể tạo đặt cọc trùng.

### FE-04 — Hoàn tất UX tải hóa đơn

**Ưu tiên:** Trung bình
**Hiện trạng:** Seller Order detail đang hiển thị số hóa đơn, trạng thái, tổng tiền và ngày phát hành; chưa thấy thao tác xem/tải hóa đơn trong các màn đã rà soát. Backend có các API truy xuất/tải hóa đơn theo báo cáo backend.

**Cần làm:**

- Xác nhận với backend owner endpoint và quyền tải hóa đơn của Buyer/Seller.
- Thêm nút xem/tải ở vị trí phù hợp khi hóa đơn đã sẵn sàng.
- Xử lý hóa đơn chưa phát hành, lỗi tải, hết hạn URL và quyền truy cập.

**Tiêu chí nghiệm thu:** Người dùng chỉ xem/tải được hóa đơn thuộc đơn hàng mình có quyền truy cập; trạng thái chưa sẵn sàng được thông báo rõ.

### FE-05 — Kiểm thử tích hợp các màn Seller hiện có

**Ưu tiên:** Cao trước khi bàn giao
**Hiện trạng:** API client và giao diện cho Seller Orders/Dashboard/Reports đã tồn tại; cần kiểm chứng bằng backend đang chạy và dữ liệu phù hợp.

**Cần kiểm tra:**

- Danh sách đơn: phân trang, mã đơn, trạng thái, trạng thái thanh toán, khoảng ngày và xóa bộ lọc.
- Chi tiết đơn: chỉ hiển thị mặt hàng thuộc Seller; tải độc lập thông tin đơn, thanh toán và hóa đơn.
- Dashboard/Reports: trạng thái lỗi từng phần, dữ liệu rỗng, bộ lọc ngày và định dạng tiền/ngày.
- Tài khoản không phải Seller hoặc không có quyền: hiển thị lỗi truy cập phù hợp.

**Tiêu chí nghiệm thu:** Không mất toàn bộ trang khi một báo cáo phụ lỗi; không hiện dữ liệu giả; các bộ lọc gửi đúng tham số backend.

### FE-06 — Kiểm thử checkout PayOS end-to-end

**Ưu tiên:** Cao trước khi phát hành
**Hiện trạng:** Luồng tạo payment intent và chuyển hướng PayOS đã có; trang kết quả dùng API trạng thái thanh toán. Việc kiểm thử giao dịch thật còn phụ thuộc cấu hình PayOS/webhook phía backend.

**Cần kiểm tra khi backend báo sẵn sàng:**

- Tạo đơn và payment intent, chuyển sang checkout URL PayOS.
- Quay lại trang kết quả với đúng `orderId`; trạng thái pending/paid/failed và thử tải lại.
- Không tạo thanh toán lặp khi người dùng bấm nhiều lần hoặc quay lại trang.
- Thông báo rõ khi thiếu URL hoặc không đọc được trạng thái.

**Tiêu chí nghiệm thu:** Trạng thái cuối cùng trên giao diện khớp trạng thái do backend xác nhận qua webhook; không coi việc quay về từ PayOS là bằng chứng đã thanh toán.

## 3. Phụ thuộc cần Backend owner xác nhận

1. Tình trạng và response contract của API báo cáo tồn kho Seller.
2. Contract tạo export, truy vấn trạng thái và tải file.
3. API nạp ví đã sẵn sàng; API đặt/hoàn cọc đấu giá và quy tắc giữ/hoàn số dư cần backend xác nhận.
4. Quyền truy cập và endpoint tải hóa đơn.
5. Chủ tài khoản PayOS cung cấp sandbox credentials qua kênh chia sẻ secret được phê duyệt; chỉ cấu hình ở backend. Webhook HTTPS local cần tunnel theo [hướng dẫn test PayOS](./commerce-payos-local-testing.md). Repository không chứa sandbox key để chuyển cho FE.

Nếu API hoặc contract chưa sẵn sàng, giữ phần tương ứng ở trạng thái **blocked** thay vì giả lập dữ liệu hoặc hoàn tất UI dựa trên giả định.

## 4. Tài liệu/source tham khảo

- [Backend integration guide](./backend-service-integration-guide.md)
- [Báo cáo công việc backend](./bao%20c%C3%A1o.md)
- Frontend Seller APIs: `nexus_ecommerce_frontend/src/api/sellerOrderApi.ts`, `nexus_ecommerce_frontend/src/api/sellerReportApi.ts`
- Frontend Seller screens: `nexus_ecommerce_frontend/src/components/seller/SellerOrdersView.tsx`, `nexus_ecommerce_frontend/src/components/seller/SellerReportsView.tsx`
- Frontend PayOS checkout: `nexus_ecommerce_frontend/src/pages/CheckoutView.tsx`, `nexus_ecommerce_frontend/src/pages/PaymentResultView.tsx`
- Frontend auction deposit dialog: `nexus_ecommerce_frontend/src/components/auction/AuctionDepositDialog.tsx`
