# Hướng Dẫn Chạy và Cấu Hình Commerce Service (Backend)

Tài liệu này hướng dẫn chi tiết cách cài đặt, cấu hình database và khởi chạy **Commerce Service** trong dự án **Nexus E-Commerce**.

---

## 1. Yêu Cầu Tiên Quyết

- **Node.js**: Phiên bản 20+ hoặc 24+
- **PostgreSQL**: Đang chạy trên máy cục bộ (hoặc Docker) tại cổng mặc định `5432`.
- Đã cài đặt thư viện (`node_modules`) ở thư mục gốc backend:
  ```bash
  cd nexus_ecommerce_backend
  npm install
  ```

---

## 2. Cấu Hình Biến Môi Trường (`.env`)

Kiểm tra file `.env` tại thư mục gốc `nexus_ecommerce_backend/`. Đảm bảo các biến sau đã được thiết lập chính xác với thông tin tài khoản PostgreSQL của bạn:

```dotenv
# Cổng chạy Commerce Service
COMMERCE_PORT=3102

# Kết nối cơ sở dữ liệu PostgreSQL của Commerce
COMMERCE_DATABASE_URL=postgresql://postgres:<your-password>@localhost:5432/nexus_manual_commerce

# Cấu hình CORS
CORS_ORIGIN=http://localhost:3001,http://localhost:5173,http://localhost:3000

# Tuỳ chọn thời gian hết hạn giỏ hàng
CART_EXPIRATION_DAYS=7
CART_MAX_ITEM_QUANTITY=999
CHECKOUT_TIMEOUT_MINUTES=15
```

> **Lưu ý:** Thay `<your-password>` bằng mật khẩu tài khoản PostgreSQL trên máy của bạn (ví dụ: `1` hoặc `postgres`).

---

## 3. Khởi Tạo Cơ Sở Dữ Liệu & Migrations

Trước khi chạy service lần đầu hoặc sau khi kéo code mới (`git pull`), hãy chạy script setup để tạo DB (nếu chưa có), chạy các migrations mới nhất và nạp dữ liệu mẫu:

```bash
# Setup toàn bộ DB, migrations và seed data:
npm run commerce:setup
```

Các lệnh bổ trợ khác:
- **Chỉ chạy migrations:** `npm run commerce:migrate`
- **Chỉ nạp dữ liệu tham chiếu (Seed):** `npm run commerce:seed`
- **Kiểm tra schema tự động:** `npm run commerce:test-schema`

---

## 4. Các Lệnh Khởi Động Service

### Cách 1: Chế độ Development (Khuyến nghị)
Tự động migrate và bật chế độ `--watch` (tự khởi động lại khi có thay đổi code):
```bash
npm run start:commerce:dev
```

### Cách 2: Chế độ thông thường
```bash
npm run start:commerce
```

### Cách 3: Build và chạy file đã biên dịch
```bash
# 1. Build service
npm run build:commerce

# 2. Chạy file dist
node dist/apps/commerce-service/main.js
```

---

## 5. Kiểm Tra Hoạt Động & Tài Liệu API

Khi service đã khởi động thành công trên cổng `3102`:

| Mục đích | Đường dẫn URL |
| :--- | :--- |
| **Swagger API Docs (Giao diện UI trực quan)** | [http://localhost:3102/api/docs](http://localhost:3102/api/docs) |
| **Health Check (Kiểm tra trạng thái & kết nối DB)** | [http://localhost:3102/health](http://localhost:3102/health) |
| **Trang chủ Service** | [http://localhost:3102/](http://localhost:3102/) |

### Kiểm tra nhanh qua Terminal (PowerShell):
```powershell
Invoke-RestMethod -Uri 'http://localhost:3102/health'
```
Kết quả phản hồi thành công:
```json
{
  "status": "ok",
  "database": "up"
}
```

---

## 6. Xử Lý Sự Cố Thường Gặp

### Lỗi xung đột cổng `3102` (`EADDRINUSE`)
Lỗi này xuất hiện khi cổng `3102` đang được sử dụng bởi một tiến trình Node.js khác hoặc service đang chạy ngầm.

**Cách khắc phục trên Windows:**
1. Mở PowerShell và tìm ID tiến trình (PID) đang chiếm cổng `3102`:
   ```powershell
   netstat -ano | findstr :3102
   ```
2. Tắt tiến trình đó (thay `<PID>` bằng số ở cột ngoài cùng bên phải):
   ```powershell
   taskkill /PID <PID> /F
   ```
3. Khởi động lại service:
   ```bash
   npm run start:commerce:dev
   ```

### Lỗi kết nối cơ sở dữ liệu (`ECONNREFUSED` hoặc sai mật khẩu)
- Kiểm tra PostgreSQL service trên Windows có đang chạy không (`services.msc` -> tìm `postgresql-x64-...`).
- Kiểm tra lại mật khẩu và port trong biến `COMMERCE_DATABASE_URL` tại file `.env`.
