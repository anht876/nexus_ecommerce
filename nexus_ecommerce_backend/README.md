# Nexus E-Commerce & Auction Backend

Backend của Nexus được triển khai dưới dạng NestJS monorepo gồm **API Gateway và 8 service nghiệp vụ**. Frontend chỉ gọi Gateway; Gateway kiểm tra JWT/role/privilege, chọn upstream và chuyển tiếp request. Mỗi service sở hữu database và contract riêng.

## 1. Sơ đồ service và cổng local

| Ứng dụng | Port mặc định | Trách nhiệm |
|---|---:|---|
| API Gateway | `3000` | Cổng HTTP duy nhất cho Frontend, Swagger, authorization và proxy |
| Identity | `3101` | Đăng nhập, tài khoản, role/privilege, session, seller application, reputation |
| Commerce | `3102` | Cart, checkout, đơn hàng, thanh toán, hóa đơn, promotion/voucher |
| Catalog | `3103` | Product, category, SKU, image, search/discovery |
| Auction | `3104` | Phiên đấu giá, bid, invitation và scheduler |
| Fulfillment | `3105` | Tồn kho, reservation/allocation nội bộ |
| Notification | `3106` | Notification, preference, event log, device token, email webhook |
| Reporting | `3107` | KPI, admin/seller reports và export |
| Chat | `3108` | Buyer–Seller chat: text/emoji, ảnh/tệp riêng tư, product card, online/last-active, WebRTC audio-call signaling (mở sau 11 tin nhắn mỗi bên); realtime qua Gateway `/realtime` |

Gateway dùng các URL/port upstream lấy từ root `.env`. Thứ tự port ở trên là mặc định local; có thể thay đổi qua environment nhưng Catalog và Commerce phải dùng hai port khác nhau.

## 2. Yêu cầu môi trường

- Node.js đáp ứng `engines` của các dependency trong `package-lock.json` và npm tương thích; xem mục 2.2 của Backend startup guide.
- PostgreSQL đang chạy; cấu hình URL database riêng cho từng service trong `.env`.
- RabbitMQ đang chạy. Có thể dùng Docker Compose chỉ để khởi chạy RabbitMQ; các NestJS app vẫn chạy trên host khi dùng script local.
- Docker Desktop chỉ bắt buộc khi chọn lệnh tự khởi chạy RabbitMQ bằng `start:all:docker:dev`.

## 3. Clone, cấu hình một mật khẩu và chạy toàn bộ local

Yêu cầu máy có Node.js phù hợp với `package-lock.json` (khuyến nghị Node.js 22.22.3+ hoặc bản LTS mới đáp ứng `engines`), PostgreSQL đang chạy và **RabbitMQ** (có thể tự khởi động qua Docker Desktop). PostgreSQL vẫn phải có sẵn tài khoản và quyền tạo database; repository không tự cài PostgreSQL server.

```powershell
git clone <URL_REPOSITORY_CUA_NHOM> nexus_ecommerce
cd nexus_ecommerce
npm run env:init
```

Mở `.env` ở root và thay **duy nhất giá trị `LOCAL_POSTGRES_PASSWORD`** nếu tất cả service dùng cùng tài khoản PostgreSQL local `postgres`. Giữ nguyên dấu nháy kép nếu mật khẩu có ký tự đặc biệt (chẳng hạn `#`). Nếu DB thuộc nhiều host/tài khoản, cấu hình từng `*_DATABASE_URL` thay thế. Không điền mật khẩu database thật vào file `.example` hay commit `.env`.

```dotenv
LOCAL_POSTGRES_PASSWORD="MAT_KHAU_POSTGRES_THUC_TE"
```

```powershell
npm run dev
```

`dev` gọi `dev:setup` trước khi start. Nếu thiếu dependencies, script chạy `npm ci` theo lockfile. Setup tự merge `.env` mẫu và tạo secret nội bộ, thay thế placeholder database URL bằng password đã nhập mà không ghi đè URL thực đã được cấu hình, tìm RabbitMQ có sẵn hoặc khởi động container nếu Docker Desktop engine đang chạy, chạy 8 quy trình schema/seed setup hiện có và RabbitMQ topology rồi mới chạy 9 tiến trình NestJS. Các bước schema setup giữ nguyên logic của service owner; không tự nạp demo ngoài Identity seed nền tảng.

Bạn cũng có thể dùng `npm run start:all:dev` (alias của `dev`), `npm run start:all:docker:dev` (yêu cầu Docker engine), `npm run dev:setup` (chỉ chuẩn bị, chưa chạy server), hoặc `npm run env:init` (chỉ tạo/merge `.env`). Khi kết thúc nhấn `Ctrl+C`.

**Không thể tự động chạy hoàn toàn nếu chưa có PostgreSQL, chưa nhập mật khẩu database đúng, hoặc RabbitMQ không khả dụng.** Thanh toán PayOS/VNPay thực tế, SendGrid và Firebase vẫn cần credential chính chủ; mặc định `PAYMENT_PROVIDER=mock` là local/demo, không đại diện cho giao dịch sandbox thật.

## 4. Kiểm tra sau khi khởi động

Trong PowerShell khác:

```powershell
npm run check:routes
npm run test:env
npm run test:three:offline
npm run gateway:smoke
npm run identity:smoke
```

`check:routes` so sánh controller thật và Gateway policy, không mở API internal/maintenance. `test:three:offline` chỉ kiểm tra hồi quy offline; `gateway:smoke` và `identity:smoke` yêu cầu server và database đang hoạt động. Kiểm thử toàn bộ còn có `npm run check:three` (cần dependencies đã cài). Tham khảo [báo cáo rà soát lần này](docs/gateway-identity-chat-audit-2026-11-22.md).

## 5. Các lệnh thường dùng

| Mục đích | Lệnh |
|---|---|
| Setup Identity | `npm run identity:setup` |
| Seed dữ liệu Identity | `npm run identity:seed` |
| Seed demo Identity | `npm run identity:seed:demo` |
| Verify Identity | `npm run identity:verify` |
| Smoke test Identity | `npm run identity:smoke` |
| Setup Gateway / env | `npm run env:init` (tương thích: `gateway:setup`) |
| Setup tất cả (không chạy server) | `npm run dev:setup` |
| Rà soát Gateway route/controller | `npm run check:routes` |
| Kiểm tra khởi tạo env | `npm run test:env` |
| Setup Chat DB/migration | `npm run chat:setup` |
| Chạy riêng Chat (watch) | `npm run start:chat:dev` |
| Build Chat | `npm run build:chat` |
| Chạy riêng unit test Chat | `npm run test:chat` |
| Kiểm tra Chat (unit test + build) | `npm run check:chat` |
| Chạy riêng Identity (watch) | `npm run start:identity:dev` |
| Chạy riêng Gateway (watch) | `npm run start:gateway:dev` |
| Chạy riêng Identity (production, đã build) | `npm run start:identity:prod` |
| Chạy riêng Gateway (production, đã build) | `npm run start:gateway:prod` |
| Chạy riêng Chat (production, đã build) | `npm run start:chat:prod` |
| Unit test Identity + build | `npm run check:identity` |
| Unit test Gateway + build | `npm run check:gateway` |
| Kiểm tra cả Identity và Gateway | `npm run check:identity:gateway` |
| Kiểm tra Identity + Chat + Gateway (phạm vi Gateway stack) | `npm run check:gateway-stack` |
| Build Identity rồi Gateway | `npm run build:gateway:identity` |
| Build toàn bộ ứng dụng | `npm run build:all` |
| Khởi động toàn bộ ứng dụng production đã build | `npm run start:all:prod` |
| Kiểm tra route, Swagger và upstream | `npm run gateway:smoke` |
| Nạp demo Identity + Catalog | `npm run seed:demo:all` |
| Dừng RabbitMQ container | `npm run docker:down` |

Các lệnh setup/seed/migrate của service khác được giữ nguyên cho người phụ trách service đó; thay đổi Gateway không tự ý điều chỉnh dữ liệu hoặc schema của các service.

Production: chạy migration/release step theo quy trình của từng service trước, sau đó `npm run build:all`; đặt `ALLOW_DEV_RESET_TOKEN=false` trong root `.env` rồi chạy `npm run start:all:prod`. `npm run start:gateway:prod` chỉ mở process API Gateway, không tự khởi động các upstream.

## 6. Frontend, Swagger và endpoint Gateway

- Frontend base URL: `http://localhost:3000/api/v1`
- Swagger UI: `http://localhost:3000/api/docs`
- Swagger JSON: `http://localhost:3000/api/docs-json`
- Gateway liveness: `http://localhost:3000/health/live`
- Gateway readiness: `http://localhost:3000/health/ready`
- Route catalog: `http://localhost:3000/api/v1/_gateway/routes`
- Upstream diagnostics: `http://localhost:3000/api/v1/_gateway/upstreams`

Frontend gọi các path canonical trong Swagger, ví dụ `/api/v1/products`, `/api/v1/cart`, `/api/v1/auctions` và `/api/v1/chat/conversations`. Chat REST được Gateway proxy đến Chat Service; socket dùng duy nhất `ws://localhost:3000/realtime` và nhận event `chat.*` theo user ID của hai người tham gia. Gateway vẫn duy trì alias service-prefix cho tương thích, nhưng không nên dùng alias làm contract mới. Alias cũ `/api/v1/auctions-service/*` đã bị loại; dùng canonical `/api/v1/auctions/*` (alias `/api/v1/auction/*` chỉ để tương thích).

**Lưu ý Cart:** endpoint đọc giỏ hàng là `GET /api/v1/cart`. `/api/v1/cart/items` chỉ hỗ trợ thêm item bằng `POST`, không có `GET /cart/items` trong controller Commerce hiện tại.

Route policy dùng cơ chế **default deny**: request không khớp policy rõ ràng sẽ không được proxy. Chỉ endpoint có controller và contract hiện tại mới được đưa vào namespace public; API nội bộ, consumer/maintenance và health probe upstream không được mở ra cho Frontend.

Ma trận method, role/privilege, namespace và trạng thái triển khai mới nhất được Gateway trả tại `GET /api/v1/_gateway/routes`; source policy nằm trong `apps/api-gateway/src/gateway-routes.ts`. Hướng dẫn cài đặt/chạy chi tiết cho thành viên Frontend nằm tại [Backend startup guide](docs/Backend_startup_guide_for_frontend.md). Contract REST/realtime và ví dụ frontend cho Chat nằm tại [Chat Service integration guide](docs/chat-service-guide.md).

## 7. Phạm vi thay đổi giữa các nhóm

- Chỉ sửa service mà bạn được phân công; không sửa controller/schema/migration/seed của service do thành viên khác sở hữu.
- API Gateway chỉ thêm route sau khi xác minh controller thật, method, global prefix và privilege upstream.
- Không đưa database credentials, JWT secret, service token, RabbitMQ credentials hoặc reset token vào Frontend/log/commit.
- Mọi thay đổi contract giữa service cần cập nhật tài liệu tích hợp và được service sở hữu xác nhận.
