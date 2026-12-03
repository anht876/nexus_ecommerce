# Nexus Marketplace & Authentication UI

Ứng dụng React/Vite dựng giao diện cho hệ thống **Nexus Marketplace & Auction**. Ứng dụng hiện tập trung vào UI và mock flow; dữ liệu sản phẩm, đấu giá, khuyến mãi và trạng thái đăng nhập đều đang dùng dữ liệu tĩnh trong bộ nhớ.

## Các khu vực giao diện

### Marketplace Home

Trang Home là màn hình mặc định của ứng dụng, gồm:

- Header marketplace với thương hiệu Nexus, thanh tìm kiếm và các tab Sản phẩm, Đấu giá, Khuyến mãi, Đơn hàng.
- Khu vực đăng nhập/đăng ký cho khách chưa đăng nhập.
- Avatar, thông báo, menu tài khoản, hồ sơ, SRS và nút đăng xuất cho trạng thái đã đăng nhập.
- Hero banner giới thiệu marketplace.
- Danh mục sản phẩm và bộ lọc sản phẩm nổi bật.
- Các thẻ sản phẩm với giá, giá cũ, đánh giá và hình ảnh.
- Khu vực các phiên đấu giá đang diễn ra.
- Banner cảm hứng mua sắm, voucher và lời kêu gọi tạo tài khoản.
- Footer với thông tin Nexus, hỗ trợ người mua và kênh liên hệ.

Các thành phần chính:

- `src/views/HomeView.tsx`
- `src/components/HomeHeader.tsx`
- `src/components/HomeFooter.tsx`

> Search, cart, order, auction, promotion và các liên kết marketplace hiện là UI placeholder. Chúng chưa gọi backend hoặc điều hướng sang các trang chức năng riêng.

### Authentication

- **Đăng nhập (`src/views/LoginView.tsx`)**
  - Email, mật khẩu, ẩn/hiện mật khẩu.
  - Tùy chọn ghi nhớ đăng nhập.
  - Liên kết quên mật khẩu và đăng ký tài khoản.
  - Hiện mô phỏng đăng nhập thành công và chuyển về Marketplace Home.

- **Đăng ký (`src/views/RegisterView.tsx`)**
  - Họ tên, email, số điện thoại, số định danh, giới tính, ngày sinh, địa chỉ.
  - Mật khẩu và xác nhận mật khẩu.
  - Hiện mô phỏng đăng ký thành công và chuyển về Marketplace Home.

- **Quên mật khẩu**
  - Bước 1: nhập email (`ForgotPasswordView.tsx`).
  - Bước 2: nhập OTP 6 chữ số (`VerifyCodeView.tsx`), tự động chuyển ô, hỗ trợ paste và đếm ngược gửi lại mã.
  - Bước 3: đặt lại mật khẩu (`ResetPasswordView.tsx`) với kiểm tra khớp mật khẩu và reset token.
  - Trang xác nhận thành công (`SuccessView.tsx`).

Luồng OTP và đặt lại mật khẩu sử dụng mock-auth-server hiện có; đây là phần duy nhất cần API khi kiểm thử.

## Cài đặt và chạy chương trình

### 1. Cài dependency cho ứng dụng

Tại thư mục gốc project:

```bash
npm install
```

### 2. Khởi chạy ứng dụng UI

```bash
npm run dev
```

Vite mặc định chạy tại `http://localhost:3001`. Nếu port này đang được sử dụng, Vite sẽ tự chọn port tiếp theo và in URL trong terminal.

### 3. Khởi chạy mock-auth-server (chỉ cần cho flow quên mật khẩu)

Mở terminal khác:

```bash
cd mock-auth-server
npm install
node server.js
```

Mock API chạy mặc định tại `http://localhost:5000`.

### 4. Kiểm tra giao diện

1. Mở URL do Vite in ra.
2. Kiểm tra Home, bộ lọc sản phẩm, menu tài khoản và responsive layout.
3. Chọn **Đăng nhập** hoặc **Tạo tài khoản** để kiểm tra mock flow.
4. Sau khi đăng nhập/đăng ký, kiểm tra Home ở trạng thái logged-in và nút đăng xuất.

### 5. Kiểm tra flow Quên mật khẩu

1. Từ màn hình đăng nhập, chọn **Quên mật khẩu?**.
2. Nhập email và chọn **Gửi mã**.
3. Nhập OTP nhận được rồi chọn **Xác minh mã**.
4. Nhập mật khẩu mới và chọn **Đặt lại mật khẩu**.

Frontend gọi các endpoint của mock-auth-server:

- `POST /api/auth/forgot-password`
- `POST /api/auth/verify-otp`
- `POST /api/auth/reset-password`

SMTP credentials của mock server được cấu hình thủ công bởi developer. Không commit `.env` hoặc bất kỳ thông tin xác thực nào vào Git.

## Kiểm tra build

```bash
npm run build
```

TypeScript hiện có thể báo các lỗi cấu hình nền liên quan đến `ImportMeta.env` và declaration của CSS; các lỗi này không ảnh hưởng đến việc Vite build và chạy UI.

## Cấu trúc chính

```text
src/
├── components/
│   ├── HomeFooter.tsx
│   └── HomeHeader.tsx
├── views/
│   ├── HomeView.tsx
│   ├── LoginView.tsx
│   ├── RegisterView.tsx
│   ├── ForgotPasswordView.tsx
│   ├── VerifyCodeView.tsx
│   ├── ResetPasswordView.tsx
│   └── SuccessView.tsx
├── App.tsx
├── authApi.ts
├── index.css
└── types.ts
```

Thư mục `frontend/` là bản tham chiếu UI cũ; ứng dụng canonical chạy từ `src/` ở thư mục gốc.
