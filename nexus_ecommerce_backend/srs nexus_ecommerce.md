# SRS - Nexus Ecommerce

## 1. Tổng quan

Hệ thống Nexus Ecommerce là nền tảng thương mại điện tử theo mô hình microservice, tập trung vào việc quản lý người dùng, quyền hạn, danh mục sản phẩm, giao dịch, đấu giá, fulfillment, thông báo và báo cáo.

Mục tiêu chính của hệ thống là:
- Quản lý tài khoản người dùng an toàn và mở rộng
- Phân quyền theo vai trò (buyer, seller, admin, staff)
- Hỗ trợ catalogue và sản phẩm
- Hỗ trợ giao dịch và đấu giá
- Theo dõi trạng thái fulfillment và thông báo
- Cung cấp báo cáo và giám sát hệ thống

## 2. Đối tượng sử dụng

### 2.1 Người mua (Buyer)
- Đăng ký, đăng nhập, quản lý hồ sơ
- Xem danh sách sản phẩm
- Mua hoặc đặt hàng
- Theo dõi trạng thái đơn hàng
- Đánh giá sau giao dịch

### 2.2 Người bán (Seller)
- Quản lý sản phẩm và giá
- Theo dõi đơn hàng
- Quản lý trạng thái giao hàng
- Tương tác với hệ thống đánh giá

### 2.3 Quản trị viên (Admin)
- Quản lý người dùng và vai trò
- Phân quyền, quản lý hệ thống
- Giám sát audit log và cấu hình
- Xử lý đánh giá, vi phạm và tranh chấp

## 3. Yêu cầu chức năng chính

### 3.1 Tài khoản và xác thực
- Người dùng có thể đăng ký tài khoản mới
- Hệ thống xác thực email và mật khẩu
- Hỗ trợ đăng nhập bằng JWT
- Hỗ trợ refresh token và logout
- Hỗ trợ reset password và forgot password

### 3.2 Phân quyền
- Hệ thống có vai trò như admin, buyer, seller
- Mỗi vai trò có các privilege riêng
- Các API nhạy cảm phải kiểm tra quyền trước khi xử lý

### 3.3 Danh mục sản phẩm
- Quản trị viên hoặc seller có thể tạo, cập nhật, xoá sản phẩm
- Hệ thống lưu thông tin tên, mô tả, giá, tồn kho, trạng thái
- Người mua có thể tìm kiếm và lọc sản phẩm

### 3.4 Giao dịch
- Hỗ trợ đặt hàng, xác nhận giao dịch, thanh toán và theo dõi trạng thái
- Mỗi giao dịch phải có định danh riêng và trạng thái rõ ràng

### 3.5 Đấu giá
- Hỗ trợ người dùng tham gia phiên đấu giá
- Hệ thống lưu mức giá mới nhất và người thắng hiện tại
- Có thể quản lý thời gian, vòng đấu giá và xác nhận giao dịch cuối cùng

### 3.6 Fulfillment
- Hệ thống quản lý đóng gói, vận chuyển và cập nhật trạng thái đơn hàng
- Có thể tích hợp với hệ thống thông báo

### 3.7 Thông báo
- Gửi email hoặc thông báo nội bộ cho sự kiện quan trọng
- Bao gồm đăng ký, reset mật khẩu, cập nhật đơn hàng, đánh giá

### 3.8 Báo cáo
- Cung cấp báo cáo về người dùng, đơn hàng, đánh giá và hoạt động hệ thống
- Admin có thể truy cập các báo cáo theo thời gian và chức năng

## 4. Yêu cầu phi chức năng

### 4.1 Bảo mật
- Mật khẩu phải được hash và không lưu dạng plaintext
- JWT dùng secret key và có thời hạn
- Có kiểm soát truy cập theo guard và decorator
- Audit log ghi lại hoạt động quan trọng

### 4.2 Độ tin cậy
- Hệ thống cần xử lý lỗi và trả về response rõ ràng
- Dữ liệu quan trọng phải được lưu trong cơ sở dữ liệu transaction-safe

### 4.3 Khả năng mở rộng
- Mỗi service chạy độc lập theo domain
- Dễ dàng thêm module mới mà không phá vỡ hệ thống hiện tại

### 4.4 Khả năng vận hành
- Có thể chạy bằng NestJS monorepo
- Mỗi service có cổng riêng
- Có thể quản lý môi trường dev, staging, production qua biến môi trường

## 5. Kiến trúc hệ thống

Hệ thống sử dụng mô hình monorepo với các service chính:
- api-gateway
- identity-service
- catalog-service
- commerce-service
- auction-service
- fulfillment-service
- notification-service
- reporting-service

Các service này kết nối với PostgreSQL và có thể giao tiếp thông qua API hoặc module nội bộ theo từng domain.

## 6. Luồng xác thực cơ bản

1. Client gửi request đến API `/api/v1/auth/register` hoặc `/api/v1/auth/login`
2. Controller nhận DTO và gọi service tương ứng
3. AuthService kiểm tra dữ liệu đầu vào, hash mật khẩu, tạo user và role
4. Hệ thống tạo access token và refresh token bằng JWT
5. Token được trả về cho client dưới dạng response
6. Mỗi request bị bảo vệ bởi guard, yêu cầu token hợp lệ

## 7. Ràng buộc dữ liệu

- Email phải hợp lệ
- Mật khẩu phải đạt độ dài tối thiểu và có định dạng phù hợp
- Ngày sinh không được ở tương lai
- Các field bắt buộc phải được validate trước khi lưu DB

## 8. Giới hạn và mở rộng tương lai

- Có thể tích hợp OAuth / Google / Facebook
- Có thể thêm multi-factor authentication
- Có thể tích hợp payment gateway thật
- Có thể triển khai microservice messaging với RabbitMQ/Kafka
- Có thể mở rộng báo cáo BI và dashboard phân tích

## 9. Kết luận

Nexus Ecommerce là một hệ thống thương mại điện tử theo hướng microservice và module hóa, chú trọng vào bảo mật, quyền hạn, quy trình xác thực và khả năng mở rộng. Module Identity Service đóng vai trò trung tâm trong việc quản lý người dùng, token, vai trò và quyền truy cập của toàn bộ hệ thống.
