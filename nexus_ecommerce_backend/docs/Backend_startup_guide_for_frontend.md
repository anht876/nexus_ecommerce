# Hướng dẫn Frontend khởi chạy Backend Project Nexus từ máy mới

> **Cập nhật 22/11/2026 — quy trình mới (ưu tiên phần này khi clone):**
> Chạy `npm run env:init` để tạo root `.env`; chỉ nhập `LOCAL_POSTGRES_PASSWORD` (mật khẩu thật của PostgreSQL local) hoặc các URL DB riêng. Chạy `npm run dev` để tự cài dependencies nếu thiếu, tự setup database, RabbitMQ và start tất cả app. Docker Desktop engine phải đang chạy nếu chưa có RabbitMQ độc lập. `npm run check:routes` kiểm tra controller/route policy. Những đoạn cũ phía dưới mô tả cách setup thủ công trước lần cập nhật này; khi mâu thuẫn, dùng quy trình mới. Mật khẩu demo/admin, token service, khoá mã hóa và callback secret local được sinh một lần trong `.env`, không in ra console và không tự xoay vòng mỗi lần start. PayOS/SendGrid/FCM cần credentials riêng.


> **Đối tượng:** Thành viên Frontend/Backend vừa clone hoặc pull repository Nexus về máy Windows và cần tự cài môi trường local.
>
> **Mục tiêu:** Cài công cụ cần thiết, cấu hình PostgreSQL và RabbitMQ, chuẩn bị `.env`, setup database, khởi chạy toàn bộ backend, kiểm tra Gateway và kết nối Realtime.
>
> **Cơ sở soạn tài liệu:** Source `nexus_ecommerce` được nhóm cung cấp và bản cập nhật ngày 22/11/2026. Source có thể thay đổi; trước khi chạy, ưu tiên `package.json`, `.env.all.example`, `.env.rabbitmq.example`, `docker-compose.yml` và README trên branch mới nhất.

---

## 1. Kiến trúc và các thành phần cần chạy

Frontend chỉ gọi một API Base URL công khai:

```text
http://localhost:3000/api/v1
```

API Gateway nhận request từ Frontend rồi chuyển tiếp đến service tương ứng. Frontend không nên gọi trực tiếp các cổng service trong luồng thông thường.

| Ứng dụng/hạ tầng | Cổng local mặc định | Vai trò |
|---|---:|---|
| API Gateway | `3000` | Cổng HTTP duy nhất Frontend gọi; đồng thời cung cấp WebSocket `/realtime` |
| Identity Service | `3101` | Tài khoản, đăng nhập, session, role và permission |
| Commerce Service | `3102` | Commerce và một phần nghiệp vụ giỏ hàng/đơn hàng |
| Catalog Service | `3103` | Sản phẩm, SKU, danh mục và tìm kiếm |
| Auction Service | `3104` | Tạo, xem, cập nhật, hủy phiên đấu giá; đặt giá và quản lý lời mời |
| Fulfillment Service | `3105` | Service kho/vận chuyển; kiểm tra trạng thái controller/API trên source hiện tại |
| Notification Service | `3106` | Tiếp nhận/xử lý event và event log; một số handler nghiệp vụ có thể chưa bật |
| Reporting Service | `3107` | Database, migrations và một số API báo cáo/admin |
| Chat Service | `3108` | Buyer–Seller chat: text/emoji, ảnh/tệp, product card, presence, WebRTC voice-call signaling; realtime qua Gateway `/realtime` |
| PostgreSQL | `5432` | Database riêng cho từng service có persistence |
| RabbitMQ AMQP | `5672` | Message broker dùng cho giao tiếp bất đồng bộ giữa backend services |
| RabbitMQ Management UI | `15672` | Giao diện quản trị RabbitMQ trên trình duyệt |

**Lưu ý về mức độ hoàn thiện:** Chạy được tám tiến trình không đồng nghĩa mọi API nghiệp vụ đã hoàn thiện. Gateway chỉ công khai các route có controller tương ứng và policy rõ ràng; một số API vẫn có thể bị đánh dấu partial hoặc policy-only. Hãy kiểm tra `GET /api/v1/_gateway/routes`, Swagger và trạng thái triển khai trước khi Frontend phụ thuộc vào API. Notification đã có SendGrid email adapter; tuy nhiên sự kiện reset-password từ Identity chưa có shared event contract, outbox publisher và Notification handler nên chưa gửi email reset end-to-end. Trong template, `NOTIFICATION_CONSUMER_ENABLED=false` giữ consumer nghiệp vụ ở trạng thái tắt cho đến khi handler tương ứng hoàn thiện; event-log consumer được cấu hình độc lập và vẫn sử dụng RabbitMQ.

### Những phần mềm cần cài

| Thành phần | Dùng để làm gì? | Bắt buộc cho quy trình full stack hiện tại? |
|---|---|---|
| Git for Windows | Clone/pull source từ GitLab | Có |
| Node.js `>=22.22.3 <23`, `>=24.15.0 <25` hoặc `>=26.0.0`, cùng npm tương thích | Chạy NestJS, scripts, migrations theo engine constraints của lockfile | Có |
| PostgreSQL | Lưu dữ liệu các service | Có |
| WSL 2 | Backend Linux container cho Docker Desktop | Có khi dùng Docker Desktop với WSL 2 backend |
| Docker Desktop | Chạy RabbitMQ từ Docker Compose | Dùng khi chọn lệnh `start:all:docker:dev`; `start:all:dev` vẫn dùng broker đã được khởi động riêng |
| RabbitMQ | Message broker cho các event backend | Có cho `start:all:dev` hiện tại |
| VS Code | Mở và chỉnh sửa source | Khuyến nghị |

**Không cần cài Nest CLI toàn cục.** Project sử dụng dependency cục bộ trong `node_modules`.

**Không cần cài Socket.IO.** Realtime hiện tại dùng WebSocket chuẩn RFC 6455, không phải Socket.IO protocol. Frontend sử dụng `WebSocket` có sẵn trong trình duyệt.

---

## 2. Cài phần mềm trên Windows

### 2.1. Git for Windows

1. Tải Git: <https://git-scm.com/install/windows>.
2. Chạy installer; có thể giữ các lựa chọn mặc định nếu nhóm không có yêu cầu riêng.
3. Đóng rồi mở lại PowerShell.
4. Kiểm tra:

```powershell
git --version
```

Nếu PowerShell không nhận diện `git`, kiểm tra Git đã cài và PATH đã được cập nhật chưa.

### 2.2. Node.js và npm

Theo engine constraints của các dependency trong `package-lock.json`, dùng một trong các dải **Node.js `>=22.22.3 <23`, `>=24.15.0 <25` hoặc `>=26.0.0`**. Node `22.16.0` không đáp ứng một số dependency. Ưu tiên Node 24 phiên bản phù hợp; không tự chọn major Current nếu CI của nhóm chưa xác nhận.

- Tải Node.js: <https://nodejs.org/en/download/>.
- Hướng dẫn npm: <https://docs.npmjs.com/downloading-and-installing-node-js-and-npm/>.

Cài Windows Installer `.msi` phù hợp với kiến trúc máy (thường là x64), giữ tùy chọn thêm Node.js vào `PATH`, sau đó đóng và mở lại PowerShell.

Kiểm tra:

```powershell
node --version
npm --version
```

Nếu `node` hoặc `npm` không được nhận diện, cài đặt lại Node.js hoặc kiểm tra PATH trước khi tiếp tục.

### 2.3. PostgreSQL

Tải PostgreSQL cho Windows: <https://www.postgresql.org/download/windows/>.

Trong quá trình cài đặt, ghi nhớ:

- Username local thường là `postgres`.
- Password là mật khẩu bạn tự đặt trong quá trình cài.
- Port mặc định là `5432`.
- PostgreSQL phải đang chạy khi setup database.

Các setup script của Nexus có thể tạo database nếu chưa tồn tại. Tài khoản trong connection URL cần quyền tạo database (`CREATEDB`). Tài khoản `postgres` được tạo bởi bộ cài local thông thường có quyền phù hợp.

Kiểm tra service PostgreSQL:

```powershell
Get-Service *postgres* | Format-Table Name, Status
```

Nếu service `Stopped`, mở Windows Services (`Win + R` → `services.msc`), tìm dịch vụ PostgreSQL tương ứng và chọn **Start**.

Kiểm tra port:

```powershell
Test-NetConnection 127.0.0.1 -Port 5432
```

Kết quả mong đợi:

```text
TcpTestSucceeded : True
```

Không cần tự tạo bảng hoặc chạy SQL migration bằng tay trong quy trình setup chuẩn của Nexus.

### 2.4. Cài WSL 2

Docker Desktop trên Windows có thể dùng WSL 2 làm backend Linux Engine.

1. Mở PowerShell bằng quyền **Run as Administrator**.
2. Kiểm tra WSL:

```powershell
wsl --version
```

3. Nếu Windows chưa có WSL, chạy:

```powershell
wsl --install
```

4. Nếu Windows yêu cầu khởi động lại, hãy **Restart máy**. Các tính năng Windows vừa bật sẽ chưa có hiệu lực đầy đủ trước khi restart.
5. Sau khi khởi động lại, mở PowerShell và kiểm tra:

```powershell
wsl --version
wsl --status
wsl -l -v
```

6. Cập nhật WSL nếu cần:

```powershell
wsl --update
```

WSL 2.1.5 trở lên là yêu cầu của Docker Desktop WSL 2 backend theo tài liệu Docker. Không bắt buộc phải cài Ubuntu riêng chỉ để sử dụng Docker từ PowerShell; cài distro Linux là tùy chọn nếu muốn làm việc trực tiếp trong Linux shell.

Tài liệu Microsoft: <https://learn.microsoft.com/windows/wsl/install>.

**Nếu `wsl --install` báo cần quyền elevation:** đóng terminal, mở PowerShell bằng **Run as Administrator**, chạy lại lệnh rồi restart Windows khi được yêu cầu.

### 2.5. Cài Docker Desktop

Tải Docker Desktop từ trang chính thức: <https://docs.docker.com/desktop/setup/install/windows-install/>.

1. Chọn installer phù hợp với máy Windows (thường Windows x86_64).
2. Chạy installer. Per-user installation phù hợp với phần lớn máy cá nhân nếu chính sách máy cho phép.
3. Chọn **Use WSL 2 instead of Hyper-V** hoặc WSL 2 backend khi installer hỏi.
4. Hoàn tất cài đặt, mở Docker Desktop từ Start Menu.
5. Trong Docker Desktop, kiểm tra Settings → General và bật **Use the WSL 2 based engine** nếu tùy chọn xuất hiện.
6. Chờ Docker Desktop báo Engine đang chạy/Engine running.

Tài liệu Docker Desktop WSL 2: <https://docs.docker.com/desktop/features/wsl/>.

### 2.6. Xác minh Docker CLI và Docker Engine

Đóng PowerShell cũ, mở cửa sổ PowerShell mới và chạy:

```powershell
docker --version
docker compose version
docker info
```

- `docker --version`: xác nhận Docker CLI được cài.
- `docker compose version`: xác nhận Docker Compose plugin được cài.
- `docker info`: phải hiển thị cả phần **Client** và **Server**. Chỉ có Client là chưa đủ; Docker Engine phải chạy.

Nếu `docker` không được nhận diện, Docker Desktop/CLI chưa cài hoặc terminal chưa nhận PATH. Nếu `docker info` báo không tìm thấy `dockerDesktopLinuxEngine`/Named Pipe, Docker CLI đã có nhưng Docker Desktop Engine chưa chạy hoặc chưa khởi động xong. Xử lý theo mục 14.

---

## 3. Clone hoặc cập nhật source code

### Trường hợp A — Chưa có project trên máy

Mở PowerShell tại thư mục muốn lưu source, ví dụ:

```powershell
cd "D:\Kì 6 OJT\Nexus_PROJECT"
git clone <GITLAB_CLONE_URL>
cd nexus_ecommerce
```

Sao chép Clone URL mới nhất từ GitLab của nhóm (HTTPS hoặc SSH theo quyền truy cập). Nếu repository đã đổi URL, không dùng URL cũ trong tài liệu này.

### Trường hợp B — Đã clone repository trước đó

```powershell
cd "D:\Kì 6 OJT\Nexus_PROJECT\nexus_ecommerce"
git status
```

Nếu có thay đổi local chưa commit, hãy commit hoặc backup trước khi pull. Sau đó cập nhật branch đang dùng:

```powershell
git pull
```

Không dùng `git reset --hard` để xử lý lỗi pull nếu chưa chắc chắn, vì lệnh đó có thể xóa thay đổi local.

### Xác nhận đang ở đúng thư mục

```powershell
Get-ChildItem package.json, package-lock.json, .env.all.example, docker-compose.yml
```

Các file trên phải có ở thư mục gốc. Tất cả lệnh npm và Docker Compose trong tài liệu này được chạy tại thư mục chứa `package.json` và `docker-compose.yml`.

---

## 4. Cài dependencies của project

Tại thư mục gốc `nexus_ecommerce`, chạy:

```powershell
npm ci
```

`npm ci` cài dependency theo `package-lock.json`. Không cần cài Nest CLI toàn cục. Không tự xóa hoặc sửa `package-lock.json` để né lỗi. Nếu thất bại do mạng/proxy/registry, kiểm tra kết nối npm hoặc hỏi team trước khi chuyển sang `npm install`.

---

## 5. Tạo và cấu hình root `.env`

`.env` chứa cấu hình riêng theo máy và **không được commit lên Git**. Không gửi file `.env` vào nhóm chat hoặc issue vì file này có database password, service token và encryption key.

### 5.1. Sao chép mẫu

Nếu chưa có `.env`, chạy:

```powershell
Copy-Item .env.all.example .env
```

Sau đó chạy bước merge env và sinh secret được hỗ trợ:

```powershell
npm run gateway:setup
```

`gateway:setup` merge các giá trị còn thiếu từ các file env example, bao gồm `.env.rabbitmq.example`, nhưng không ghi đè giá trị đã được cấu hình khác rỗng. Script có thể sinh các secret `GENERATE_*` được hỗ trợ. Script **tự sinh** `SEED_ADMIN_PASSWORD` và `SEED_DEMO_PASSWORD` khi còn placeholder (xem ghi chú cập nhật phía trên).

Mở file:

```powershell
notepad .env
```

### 5.2. Database connection URLs

Cấu trúc PostgreSQL URL:

```text
postgresql://<username>:<password>@localhost:5432/<database_name>
```

Các biến database trong source hiện tại:

```dotenv
IDENTITY_DATABASE_URL=postgresql://postgres:<POSTGRES_PASSWORD>@localhost:5432/nexus_manual_identity
CATALOG_DATABASE_URL=postgresql://postgres:<POSTGRES_PASSWORD>@localhost:5432/nexus_manual_catalog
COMMERCE_DATABASE_URL=postgresql://postgres:<POSTGRES_PASSWORD>@localhost:5432/nexus_manual_commerce
AUCTION_DATABASE_URL=postgresql://postgres:<POSTGRES_PASSWORD>@localhost:5432/nexus_manual_auction
FULFILLMENT_DATABASE_URL=postgresql://postgres:<POSTGRES_PASSWORD>@localhost:5432/nexus_fulfillment
NOTIFICATION_DATABASE_URL=postgresql://postgres:<POSTGRES_PASSWORD>@localhost:5432/nexus_manual_notification
REPORTING_DATABASE_URL=postgresql://postgres:<POSTGRES_PASSWORD>@localhost:5432/nexus_manual_reporting
# Optional: Chat can derive host/credentials from Commerce while keeping its own database.
CHAT_DATABASE_URL=postgresql://postgres:<POSTGRES_PASSWORD>@localhost:5432/nexus_manual_chat
```

Thay `<POSTGRES_PASSWORD>` bằng password thực tế ở các URL bạn cấu hình tường minh. Không để nguyên placeholder trong URL Identity/Catalog/Commerce/Auction/Fulfillment/Notification/Reporting. Riêng `CHAT_DATABASE_URL` có thể để template placeholder hoặc bỏ trống: Chat sẽ lấy host/username/password từ `COMMERCE_DATABASE_URL` và đổi database path sang `nexus_manual_chat`. Nếu cung cấp Chat URL riêng, URL đó phải dùng đúng database `nexus_manual_chat` khi chạy local migration. `AUCTION_DATABASE_URL` và `FULFILLMENT_DATABASE_URL` là các biến bắt buộc; giá trị database name được lấy từ URL. File `.env.all.example` trong source được kiểm tra hiện dùng `nexus_fulfillment`, trong khi một môi trường local trước đó đã dùng `nexus_manual_fulfillment`. **Hãy giữ database name theo `.env`/branch nhóm đang dùng và không tự đổi tên database đã có dữ liệu.** Nếu cần đồng nhất tên, nhóm phải thống nhất và xử lý migration/DB riêng.

`NOTIFICATION_DATABASE_URL` có trong template. Khi bỏ trống, script/runtime hỗ trợ suy ra database `nexus_manual_notification` từ `COMMERCE_DATABASE_URL`. `REPORTING_DATABASE_URL` là tùy chọn; khi bỏ trống, script/runtime hỗ trợ suy ra database `nexus_manual_reporting` từ `COMMERCE_DATABASE_URL`. Chat cũng sở hữu database riêng `nexus_manual_chat`; khi `CHAT_DATABASE_URL` còn placeholder hoặc bỏ trống, `chat:setup` và Chat process tự suy ra host/credentials từ `COMMERCE_DATABASE_URL` nhưng luôn sử dụng database riêng này. URL đã suy ra chỉ tồn tại trong process, không ghi ngược password vào `.env`. Các URL chỉ được truyền cho service sở hữu chúng.

**Password có ký tự đặc biệt:** vì password nằm trong URL, các ký tự dành riêng cần được URL-encode. Ví dụ `@` → `%40`, `#` → `%23`, `/` → `%2F`, `%` → `%25`. Nếu URL parse sai hoặc nhận lỗi `password authentication failed`, kiểm tra encoding và thông tin đăng nhập.

### 5.3. Seed passwords

Tự đặt password local mạnh cho hai biến:

```dotenv
SEED_ADMIN_PASSWORD=<STRONG_LOCAL_ADMIN_PASSWORD>
SEED_DEMO_PASSWORD=<STRONG_LOCAL_DEMO_PASSWORD>
```

- `SEED_ADMIN_PASSWORD`: password seed cho tài khoản `admin@nexus.local` khi tạo admin trong database mới.
- `SEED_DEMO_PASSWORD`: chỉ dùng khi chủ động chạy demo seed Identity.

Nếu user admin đã tồn tại, đổi `SEED_ADMIN_PASSWORD` trong `.env` không tự thay password hash hiện có. Hãy dùng quy trình đổi/reset password do nhóm thống nhất; không xóa database tùy tiện.

### 5.4. Secret được sinh tự động

Khi còn placeholder được hỗ trợ, `gateway:setup` sinh các secret local như:

- `JWT_SECRET`
- `DATA_ENCRYPTION_KEY`
- `GATEWAY_INTERNAL_SECRET`
- `SERVICE_TOKEN_IDENTITY`, `SERVICE_TOKEN_CATALOG`, `SERVICE_TOKEN_COMMERCE`, `SERVICE_TOKEN_AUCTION`, `SERVICE_TOKEN_FULFILLMENT`, `SERVICE_TOKEN_NOTIFICATION`, `SERVICE_TOKEN_REPORTING`, `SERVICE_TOKEN_CHAT`

Không chép secret của thành viên khác sang máy bạn. Không commit `.env`.

**Không tự thay `DATA_ENCRYPTION_KEY` sau khi Identity đã lưu dữ liệu được mã hóa.** Thay key có thể khiến dữ liệu cũ không giải mã được. Mỗi máy local cần giữ key ổn định trong `.env` của chính máy đó.

### 5.5. CORS và port

Cấu hình port mặc định trong source hiện tại:

```dotenv
GATEWAY_PORT=3000
IDENTITY_PORT=3101
COMMERCE_PORT=3102
CATALOG_PORT=3103
AUCTION_PORT=3104
FULFILLMENT_PORT=3105
NOTIFICATION_PORT=3106
REPORTING_PORT=3107
CHAT_PORT=3108
CHAT_BASE_URL=http://127.0.0.1:3108
CHAT_UPSTREAM_PREFIX=/api/v1

NODE_ENV=development
CORS_ORIGIN=http://localhost:5173,http://localhost:3000
ALLOW_DEV_RESET_TOKEN=true
```

`ALLOW_DEV_RESET_TOKEN=true` chỉ dành cho local development; không bật trong production. Nếu Frontend chạy cổng khác `5173`, thêm đúng origin (scheme + host + port) vào `CORS_ORIGIN`, phân tách bằng dấu phẩy. Nếu đổi `*_PORT`, cập nhật `*_BASE_URL` tương ứng. Không đặt Commerce và Catalog cùng port.

Một số URL gọi trực tiếp giữa các backend process trên máy host có trong template:

```dotenv
CATALOG_API_URL=http://127.0.0.1:3103
FULFILLMENT_API_URL=http://127.0.0.1:3105
```

Đây không phải URL Frontend gọi qua Gateway. Không nhầm các URL nội bộ này với `CATALOG_BASE_URL`/`FULFILLMENT_BASE_URL`. `npm run gateway:setup` đồng bộ `FULFILLMENT_API_TOKEN` với `SERVICE_TOKEN_COMMERCE`; `tools/start-all.cjs` chỉ chuyển cùng credential đó vào process Commerce (client) và Fulfillment (guard), không phát tán sang service khác. Khi chạy hai service riêng, đặt hai biến bằng cùng một giá trị tối thiểu 32 ký tự.

---

## 6. Khởi động RabbitMQ cho Nexus

RabbitMQ là message broker dùng cho giao tiếp bất đồng bộ giữa backend services. Nó khác WebSocket: RabbitMQ truyền event giữa backend; WebSocket Gateway đẩy thông tin realtime đến browser.

Trong source hiện tại, `docker-compose.yml` khai báo service `rabbitmq`, image `rabbitmq:3.13-management`, ánh xạ:

- `5672`: AMQP port, backend kết nối tới đây.
- `15672`: RabbitMQ Management UI.
- Docker volume `rabbitmq_data`: lưu trạng thái broker.

### 6.1. Khởi động container

Trước tiên phải mở Docker Desktop và bảo đảm `docker info` hiển thị phần Server. Sau khi đã tạo/cập nhật root `.env`, chạy setup để sinh credential RabbitMQ và đồng bộ URL kết nối:

```powershell
npm run gateway:setup
npm run docker:up
```

Lệnh `docker:up` tương đương `docker compose up -d --wait rabbitmq`; Compose chỉ khởi chạy broker, không container hóa các NestJS service.

Kiểm tra container:

```powershell
docker compose ps rabbitmq
```

Xem log:

```powershell
docker compose logs --tail 80 rabbitmq
```

Kiểm tra port AMQP:

```powershell
Test-NetConnection 127.0.0.1 -Port 5672
```

Kết quả mong đợi:

```text
TcpTestSucceeded : True
```

Management UI (tùy chọn): <http://localhost:15672>. Cổng `15672` là giao diện quản trị; backend dùng `5672`.

### 6.2. Credential RabbitMQ trên volume đã tồn tại

Với volume mới, `docker-compose.yml` khởi tạo user theo `RABBITMQ_USER` và `RABBITMQ_PASSWORD` trong root `.env` (mặc định user `nexus_app` do `gateway:setup` chuẩn bị). Không dùng `guest/guest` cho ứng dụng.

RabbitMQ chỉ áp dụng `RABBITMQ_DEFAULT_USER` và `RABBITMQ_DEFAULT_PASS` khi khởi tạo database broker lần đầu. Nếu đang dùng volume `rabbitmq_data` từ lần chạy cũ, đổi biến Compose **không** tự đổi user/password đã lưu trong broker. Khi gặp `ACCESS_REFUSED`, hãy cập nhật user trong broker hiện hữu rồi đồng bộ cả hai biến `.env` và URL kết nối. Chạy block sau trong PowerShell ở thư mục gốc Nexus:

```powershell
# Tạo password ngẫu nhiên 64 ký tự hex.
$rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
$bytes = New-Object byte[] 32
$rng.GetBytes($bytes)
$rng.Dispose()
$rmqPassword = [BitConverter]::ToString($bytes).Replace('-', '').ToLowerInvariant()

$users = docker compose exec -T rabbitmq rabbitmqctl list_users
if ($LASTEXITCODE -ne 0) { throw "Không đọc được RabbitMQ users. Kiểm tra container/log." }
if (($users -join "`n") -match '(?m)^nexus_app(?:\s|$)') {
    docker compose exec -T rabbitmq rabbitmqctl change_password nexus_app $rmqPassword
} else {
    docker compose exec -T rabbitmq rabbitmqctl add_user nexus_app $rmqPassword
}
if ($LASTEXITCODE -ne 0) { throw "Không tạo/cập nhật được RabbitMQ user." }

docker compose exec -T rabbitmq rabbitmqctl set_permissions -p / nexus_app ".*" ".*" ".*"
if ($LASTEXITCODE -ne 0) { throw "Không cấp được quyền trên RabbitMQ vhost /." }

# Cập nhật RABBITMQ_USER, RABBITMQ_PASSWORD và RABBITMQ_URL trong root .env.
$envPath = Join-Path (Get-Location) '.env'
if (!(Test-Path $envPath)) { throw "Không tìm thấy root .env. Chạy npm run gateway:setup trước." }
$content = [System.IO.File]::ReadAllText($envPath)
foreach ($entry in @(
    @{ Key = 'RABBITMQ_USER'; Value = 'nexus_app' },
    @{ Key = 'RABBITMQ_PASSWORD'; Value = $rmqPassword },
    @{ Key = 'RABBITMQ_URL'; Value = "amqp://nexus_app:$rmqPassword@127.0.0.1:5672" }
)) {
    $line = "$($entry.Key)=$($entry.Value)"
    $pattern = "(?m)^\s*$($entry.Key)\s*=.*$"
    if ([regex]::IsMatch($content, $pattern)) {
        $content = [regex]::Replace($content, $pattern, [System.Text.RegularExpressions.MatchEvaluator]{ param($m) $line })
    } else {
        $content = $content.TrimEnd() + "`r`n" + $line + "`r`n"
    }
}
$encoding = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($envPath, $content, $encoding)
Remove-Variable rmqPassword, bytes
Write-Host "Đã cập nhật credential nexus_app trong broker và root .env."
```

Chỉ cần block này khi volume cũ đang giữ credential không khớp hoặc chưa có user `nexus_app`. Không cần chạy lại cho volume mới vừa được Compose khởi tạo với root `.env` hiện tại.

### 6.3. Kiểm tra `RABBITMQ_URL`

Mở root `.env` và xác nhận có đủ ba giá trị đồng bộ:

```dotenv
RABBITMQ_USER=nexus_app
RABBITMQ_PASSWORD=<MAT_KHAU_HEX>
RABBITMQ_URL=amqp://nexus_app:<MAT_KHAU_HEX>@127.0.0.1:5672
```

`gateway:setup` tự sinh `RABBITMQ_PASSWORD` khi giá trị còn placeholder và đồng bộ username/password vào `RABBITMQ_URL`; secret không được in ra log. Không commit root `.env` hoặc gửi các credential này cho Frontend. Với volume cũ, hãy dùng mục 6.2 để cập nhật tài khoản bên trong broker; Compose environment chỉ bootstrap volume mới.

### 6.4. Khởi tạo topology

Chạy:

```powershell
npm run rabbitmq:setup
```

Lệnh gọi `node tools/setup-topology.cjs` để khai báo exchange, queue, binding, retry queue và dead-letter queue theo topology Nexus. Nó **không** cài đặt RabbitMQ, không khởi động Docker container và không tự tạo credential.

Topology có thể được khai báo lại. Không xóa Docker volume để xử lý lỗi xác thực thông thường.

---

## 7. Setup database và khởi chạy toàn bộ backend

### 7.1. Checklist trước khi chạy

- `git --version`, `node --version` và `npm --version` chạy thành công.
- `npm ci` đã hoàn tất.
- PostgreSQL đang chạy và port `5432` truy cập được.
- Root `.env` đã có database URLs cho Identity, Catalog, Commerce, Auction, Fulfillment, Chat; seed passwords và secrets local. Đặc biệt Auction bắt buộc `AUCTION_DATABASE_URL`.
- Docker Desktop Engine đang chạy; `docker info` có phần Server.
- RabbitMQ container đang chạy; port `5672` truy cập được.
- `RABBITMQ_URL` sử dụng credential hợp lệ; user có quyền trên vhost `/`.

### 7.2. Lệnh chính — setup và chạy toàn bộ

Tại thư mục gốc `nexus_ecommerce`, chạy:

```powershell
npm run start:all:dev
```

Trong `package.json` của source được kiểm tra, lệnh tổng thực hiện theo thứ tự:

1. `gateway:setup` — merge env examples, bổ sung cấu hình còn thiếu và sinh secret được hỗ trợ.
2. `identity:setup` — tạo database Identity nếu chưa có, áp schema, seed roles/privileges/system configs/admin và verify.
3. `catalog:setup` — tạo database Catalog nếu chưa có, chạy migrations và seed.
4. `commerce:setup` — tạo database Commerce nếu chưa có, chạy migrations và seed dữ liệu tham chiếu.
5. `auction:setup` — compile migration runner và chuẩn bị database/schema Auction.
6. `fulfillment:setup` — tạo database Fulfillment theo URL cấu hình, chạy migrations, verify tables và default warehouse.
7. `notification:setup` — compile migration runner, tạo database Notification nếu cần và chạy TypeORM migrations.
8. `reporting:setup` — tạo database Reporting nếu cần và chạy migrations.
9. `chat:setup` — tạo database Chat local `nexus_manual_chat` nếu cần và chạy migration schema hội thoại/tin nhắn.
10. `rabbitmq:setup` — khai báo exchange, queue, binding, retry queue và dead-letter queue.
11. `node tools/start-all.cjs` — khởi động chín NestJS app ở chế độ development/watch (tám upstream và Gateway).

Chín tiến trình được khởi động gồm API Gateway và tám upstream. `tools/start-all.cjs` mở Identity, Catalog, Commerce, Auction, Fulfillment, Notification, Reporting, Chat trước, sau đó mới mở API Gateway để frontend-facing entrypoint không được start trước các upstream. Đây là thứ tự tạo tiến trình, **không phải readiness barrier**; script không đợi database/application health của tám upstream trước khi tiếp tục.

**Quan trọng:** `start:all:dev` sẽ tận dụng broker có sẵn hoặc thử khởi động RabbitMQ bằng Docker Compose nếu Docker Desktop engine đang chạy; script không thể tự mở ứng dụng Docker Desktop. Dùng `npm run start:all:docker:dev` để chạy `gateway:setup` → `docker compose up -d --wait rabbitmq` → các bước setup DB/topology → tám service nghiệp vụ và API Gateway. Nếu dùng `start:all:dev`, bạn phải tự khởi động broker trước. `docker compose up` chỉ khởi chạy RabbitMQ; NestJS services vẫn chạy trên host, chưa được container hóa.

Sau khi các process khởi chạy, kiểm tra Gateway và khả năng kết nối upstream bằng `npm run gateway:smoke`. Smoke test xác nhận route metadata, Swagger và probe upstream; nó không thay thế việc kiểm thử từng business workflow bằng payload/token hợp lệ.

`start-all.cjs` chỉ giữ `JWT_SECRET`, `JWT_ISSUER` và `JWT_AUDIENCE` trong các process cần tự xác minh JWT do Identity phát hành (Identity, Commerce, Catalog, Auction, Fulfillment, Notification, Reporting và Chat). Các secret khác vẫn được giới hạn theo service sở hữu; không vì một upstream cần xác minh JWT mà chia sẻ database credential hoặc service token của service khác.

Giữ terminal chạy backend mở trong suốt quá trình phát triển. Nhấn `Ctrl + C` tại terminal đó để dừng các tiến trình backend.

### 7.3. Chạy từng bước khi cần tìm lỗi

```powershell
npm run gateway:setup
npm run identity:setup
npm run catalog:setup
npm run commerce:setup
npm run auction:setup
npm run fulfillment:setup
npm run notification:setup
npm run reporting:setup
npm run chat:setup
npm run rabbitmq:setup
node tools/start-all.cjs
```

`node tools/start-all.cjs` khởi tạo tám upstream trước, API Gateway sau cùng. Lệnh này không tự setup database/RabbitMQ và không chờ readiness; chỉ dùng trực tiếp sau khi các bước setup bên trên đã hoàn tất. Thông thường chỉ cần `npm run start:all:dev`.

### 7.4. Nạp dữ liệu demo (không tự chạy khi startup)

Sau khi backend đã chạy và database setup thành công, nếu cần dữ liệu demo cho Frontend, mở PowerShell thứ hai tại thư mục gốc rồi chạy:

```powershell
npm run seed:demo:all
```

Lệnh tổng hợp hiện chạy:

- `identity:seed:demo`: nạp demo Identity.
- `catalog:seed:demo`: tạo tối đa 30 sản phẩm demo Catalog, activate tối đa 10 sản phẩm mới được tạo theo script hiện tại.

Catalog seeder cần Identity và Catalog service đang chạy. Lệnh không tạo dữ liệu demo cho Commerce, Auction, Fulfillment, Notification hoặc Reporting. Chỉ dùng trong development, không dùng trên production.

---

## 8. Kiểm tra backend sau khi khởi động

Mở PowerShell thứ hai ở thư mục gốc; không đóng terminal đang chạy `start:all:dev`.

### 8.1. Kiểm tra Gateway health

```powershell
Invoke-RestMethod "http://127.0.0.1:3000/api/v1/health/live"
Invoke-RestMethod "http://127.0.0.1:3000/api/v1/health/ready"
```

### 8.2. Kiểm tra upstreams

```powershell
$result = Invoke-RestMethod "http://127.0.0.1:3000/api/v1/_gateway/upstreams"
$result | ConvertTo-Json -Depth 10
```

Khi cả tám upstream được khởi động và URL/port chính xác, kết quả kỳ vọng có `total = 8`, `reachable = 8`, `unreachable = 0`. Chat readiness kiểm tra cả kết nối đến database `nexus_manual_chat`. Nếu chưa đạt, kiểm tra log tiến trình service tương ứng và `*_BASE_URL` trong `.env`. Với Chat, kiểm tra thêm `CHAT_DATABASE_URL`, `SERVICE_TOKEN_CHAT`, `GATEWAY_INTERNAL_BASE_URL` và Catalog upstream URL khi tạo hội thoại gắn sản phẩm.

### 8.3. Kiểm tra route catalog

```powershell
Invoke-RestMethod "http://127.0.0.1:3000/api/v1/_gateway/routes" |
  ConvertTo-Json -Depth 10
```

Route/policy xuất hiện trong Gateway không chứng minh endpoint nghiệp vụ đã có code trong service đích. Kiểm tra trường trạng thái triển khai và Swagger trước khi sử dụng.

### 8.4. Chạy smoke test/build

```powershell
npm run check:gateway-stack
npm run gateway:smoke
npm run identity:verify
npm run identity:smoke
npm run commerce:test-schema
npm run build:all
```

`gateway:smoke` kiểm tra health, Swagger, route catalog và probe upstream; không kiểm thử toàn bộ nghiệp vụ. `build:all` build lần lượt tám service nghiệp vụ cùng API Gateway và hữu ích khi xác nhận compile trước khi bàn giao.

### 8.5. Swagger và đăng nhập admin

Swagger tổng Gateway:

- UI: <http://localhost:3000/api/docs>
- OpenAPI JSON: <http://localhost:3000/api/docs-json>

Trong Swagger, tìm `POST /api/v1/auth/login`, chọn **Try it out** và gửi:

```json
{
  "username": "admin@nexus.local",
  "password": "GIÁ_TRỊ_SEED_ADMIN_PASSWORD_TRONG_ENV"
}
```

`username` có thể là email hoặc số điện thoại. Password trên là giá trị `SEED_ADMIN_PASSWORD` trong root `.env` lúc tài khoản admin được seed. Response thành công trả `data.accessToken` và `data.refreshToken`.

Để gọi API có bảo vệ:

1. Sao chép `data.accessToken` từ response login.
2. Nhấn **Authorize** ở đầu Swagger.
3. Dán access token vào ô Bearer Auth; không dán refresh token.
4. Bấm **Authorize** và đóng hộp thoại.
5. Thử `GET /api/v1/me`.

Request cần có header:

```http
Authorization: Bearer <ACCESS_TOKEN>
```

Nếu không có header, tải lại Swagger bằng `Ctrl + F5`, Authorize lại và kiểm tra `/api/docs-json`. Nếu có header nhưng nhận `401`, kiểm tra token và session Identity.

---

## 9. Cấu hình Frontend gọi Gateway

Frontend chỉ dùng REST API Base URL:

```text
http://localhost:3000/api/v1
```

Tên biến phụ thuộc repository Frontend:

- Vite: thường dùng `VITE_API_BASE_URL`.
- Create React App: thường dùng `REACT_APP_API_URL`.

Đặt biến trong file môi trường của **repository Frontend**, theo cấu hình dự án Frontend. Không sao chép `JWT_SECRET`, database password, `DATA_ENCRYPTION_KEY` hoặc `SERVICE_TOKEN_*` sang Frontend.

Nếu trình duyệt báo CORS, kiểm tra `CORS_ORIGIN` trong root `.env` backend có chứa chính xác origin Frontend (scheme + host + port) hay chưa, sau đó khởi động lại backend.

---

## 10. Realtime của Nexus — Frontend và các service kết nối

### 10.1. Kiến trúc và giao thức

API Gateway là đầu mối WebSocket duy nhất:

```text
Frontend Browser
    │ ws://localhost:3000/realtime
    │ gửi access token trong auth frame đầu tiên
    ▼
API Gateway — WebSocket RFC 6455
    │ xác thực token/session qua Identity
    │ tự xác định user/role audience
    │
    ▲ POST /internal/v1/realtime/events
    │ X-Calling-Service + X-Service-Token
    │
Identity / Catalog / Commerce / Auction / Fulfillment / Notification / Reporting
```

**Lưu ý:** triển khai hiện tại dùng WebSocket chuẩn RFC 6455, **không phải Socket.IO**. Không cài `socket.io-client`; Frontend dùng `WebSocket` có sẵn trong trình duyệt. Service khác không tự mở WebSocket server riêng; service gửi event qua endpoint nội bộ Gateway.

### 10.2. Frontend kết nối

URL local:

```text
ws://localhost:3000/realtime
```

Khi socket mở, Frontend phải gửi frame JSON đầu tiên trong vòng 5 giây:

```json
{
  "type": "auth",
  "accessToken": "<ACCESS_TOKEN>"
}
```

Không truyền token trong query string hoặc URL. Khi xác thực thành công, Gateway trả frame `ready`:

```json
{
  "type": "ready",
  "data": {
    "userId": "<user-id>",
    "roles": ["BUYER"],
    "sessionId": "<session-id>"
  }
}
```

Gateway tự đăng ký kết nối theo user/role mà Identity xác nhận. Frontend không được tự chọn room.

Ví dụ TypeScript tối thiểu:

```typescript
const socket = new WebSocket('ws://localhost:3000/realtime');

socket.addEventListener('open', () => {
  socket.send(JSON.stringify({ type: 'auth', accessToken }));
});

socket.addEventListener('message', (message) => {
  let frame: any;
  try {
    frame = JSON.parse(String(message.data));
  } catch {
    return;
  }

  if (frame.type === 'ready') {
    console.info('Realtime authenticated', frame.data);
  } else if (frame.type === 'event') {
    console.info('Realtime event', frame.event);
    // Với dữ liệu chính thức/đầy đủ, refetch REST API tương ứng.
  } else if (frame.type === 'error') {
    console.warn('Realtime error', frame.code);
  } else if (frame.type === 'pong') {
    // Heartbeat response.
  }
});

socket.addEventListener('close', (event) => {
  console.info('Realtime disconnected', event.code, event.reason);
  // Refresh token qua REST nếu cần, sau đó tạo WebSocket mới.
});
```

Client có thể gửi heartbeat:

```typescript
if (socket.readyState === WebSocket.OPEN) {
  socket.send(JSON.stringify({ type: 'ping' }));
}
```

Gateway trả `pong`. Ping/pong không gia hạn idle timeout của Identity. Frontend cần quản lý reconnect có backoff và chỉ kết nối lại khi có access token hợp lệ.

Event frame mẫu:

```json
{
  "type": "event",
  "event": {
    "eventId": "<event-id>",
    "type": "commerce.order.status.changed",
    "source": "commerce",
    "occurredAt": "2026-11-04T02:30:00.000Z",
    "data": {
      "orderId": "<order-id>",
      "status": "PAID"
    }
  }
}
```

### 10.3. Backend service gửi event qua Gateway

Mỗi service dùng service token riêng trong root `.env`. Ví dụ Commerce dùng `SERVICE_TOKEN_COMMERCE`; Identity dùng `SERVICE_TOKEN_IDENTITY`. `gateway:setup` tạo token nếu còn placeholder. Với luồng Commerce → Fulfillment, script đồng bộ `FULFILLMENT_API_TOKEN` thành alias của `SERVICE_TOKEN_COMMERCE` và chỉ chuyển credential caller này đến process Commerce + Fulfillment; các service khác không nhận nó.

Endpoint nội bộ:

```http
POST http://127.0.0.1:3000/internal/v1/realtime/events
Content-Type: application/json
X-Calling-Service: commerce
X-Service-Token: <SERVICE_TOKEN_COMMERCE>
```

Body gửi cho một user:

```json
{
  "type": "commerce.order.status.changed",
  "data": {
    "orderId": "<order-id>",
    "status": "PAID"
  },
  "audience": {
    "userIds": ["<buyer-user-id>"]
  }
}
```

Body gửi theo role:

```json
{
  "type": "auction.bid.created",
  "data": {
    "auctionId": "<auction-id>",
    "bidId": "<bid-id>"
  },
  "audience": {
    "roles": ["ADMIN", "SUPPORT_STAFF"]
  }
}
```

Quy tắc cho service owner:

- Backend service gọi endpoint nội bộ của Gateway, không tự mở WebSocket server.
- Dùng đúng `X-Calling-Service` và token tương ứng; tên service viết thường.
- Không đưa `SERVICE_TOKEN_*` vào Frontend, log hoặc Git.
- Chỉ publish sau khi transaction nghiệp vụ commit thành công.
- Không gửi access/refresh token, dữ liệu thanh toán nhạy cảm hoặc PII không cần thiết.
- Event là best-effort, không có lưu trữ/replay khi client offline. Frontend phải gọi REST để đồng bộ dữ liệu chuẩn khi reconnect.
- Nếu service chạy trong container khác, URL nội bộ phải là hostname/service DNS có thể truy cập; không mặc định dùng `127.0.0.1` từ container đó.

### 10.4. Các event Identity đã tích hợp

| Event | Ý nghĩa |
|---|---|
| `identity.session.created` | Session mới được tạo; Frontend có thể refetch danh sách sessions |
| `identity.session.revoked` | Một session bị thu hồi; Gateway đóng socket tương ứng |
| `identity.sessions.revoked` | Nhiều/tất cả session của user bị thu hồi |
| `identity.authorization.changed` | Role, permission hoặc trạng thái tài khoản thay đổi; cần xác thực lại |
| `identity.profile.updated` | Hồ sơ user thay đổi; refetch `/api/v1/me` |
| `identity.address.changed` | Địa chỉ user được thêm/sửa/xóa; refetch `/api/v1/me/addresses` |
| `identity.account-mode.changed` | Buyer/Seller active mode của session thay đổi |
| `identity.seller-upgrade.requested` | User tạo yêu cầu nâng cấp Seller |
| `identity.seller-upgrade.cancelled` | User hủy yêu cầu nâng cấp Seller |
| `identity.seller-upgrade.approved` | Yêu cầu nâng cấp Seller được duyệt |
| `identity.seller-upgrade.rejected` | Yêu cầu nâng cấp Seller bị từ chối |
| `identity.reputation.updated` | Reputation của user thay đổi |

Các event nghiệp vụ khác cần được service owner tương ứng triển khai publish; việc Gateway có endpoint phát event không có nghĩa các service đã tự tích hợp.

### 10.5. Close code và giới hạn

| Close code | Ý nghĩa | Frontend nên làm gì? |
|---|---|---|
| `4001` | Session bị thu hồi/logout/rotation | Kiểm tra session; refresh token nếu còn hợp lệ hoặc đăng nhập lại |
| `4002` | Quyền hoặc trạng thái tài khoản thay đổi | Gọi REST kiểm tra quyền/session và xác thực lại |
| `4003` | Access token hết hạn | Refresh token qua REST rồi kết nối lại |
| `1013` | Identity tạm thời không khả dụng hoặc Gateway quá tải/chậm | Reconnect có backoff khi hệ thống ổn định |
| `1008` | Auth frame sai/thiếu/không hợp lệ | Kiểm tra auth frame và access token |
| `1009` | Frame quá lớn | Giảm kích thước payload |

Gateway kiểm tra session/quyền định kỳ ở chế độ read-only; thao tác này không cập nhật `lastUsedAt`, vì vậy socket không kéo dài `SESSION_TIMEOUT_MINUTES`. Realtime hiện là best-effort và lưu kết nối trong bộ nhớ một tiến trình Gateway; chưa có replay/offline delivery hoặc fan-out liên tiến trình khi scale nhiều Gateway replica.

---

## 11. Lỗi thường gặp và cách xử lý

### 11.1. `docker` is not recognized

Docker CLI chưa cài hoặc terminal chưa nhận PATH.

- Cài Docker Desktop: <https://docs.docker.com/desktop/setup/install/windows-install/>.
- Mở Docker Desktop từ Start Menu.
- Đóng/mở PowerShell mới.
- Kiểm tra `docker --version` và `docker compose version`.

### 11.2. `docker` nhận diện nhưng `docker info` báo lỗi `dockerDesktopLinuxEngine` / Named Pipe

Docker CLI đã cài nhưng Docker Desktop Engine chưa chạy hoặc chưa sẵn sàng.

1. Mở Docker Desktop và chờ Engine running.
2. Nếu vẫn lỗi, chạy:

```powershell
wsl --shutdown
```

3. Mở lại Docker Desktop và chờ Engine khởi động.
4. Chạy `docker info`; cần có cả phần Client và Server.

Không cần cài lại WSL/Docker ngay khi chỉ gặp lỗi pipe.

### 11.3. WSL báo cần quyền elevation hoặc yêu cầu restart

Chạy `wsl --install` trong PowerShell **Run as Administrator**. Nếu Windows báo thay đổi chưa có hiệu lực đến khi reboot, hãy restart máy trước khi cài/khởi động Docker Desktop.

### 11.4. RabbitMQ `ECONNREFUSED localhost:5672`

Broker chưa chạy, container chưa healthy hoặc port chưa publish.

```powershell
docker compose up -d rabbitmq
docker compose ps rabbitmq
docker compose logs --tail 80 rabbitmq
Test-NetConnection 127.0.0.1 -Port 5672
```

`TcpTestSucceeded` phải là `True` trước khi chạy `npm run rabbitmq:setup`.

### 11.5. RabbitMQ `ACCESS_REFUSED` / Login refused using PLAIN

Broker đã nhận kết nối nhưng từ chối xác thực hoặc user không có quyền trên virtual host.

- Mở root `.env`, kiểm tra `RABBITMQ_URL` có đúng username/password đang tồn tại trong broker hay không.
- Không để nguyên placeholder `amqp://<user>:<password>@localhost:5672`.
- Ưu tiên user riêng `nexus_app`, tạo/cập nhật theo mục 6.2 và cấp quyền trên vhost `/`.
- Nếu password có ký tự đặc biệt, URL-encode.
- Xem `docker compose logs --tail 80 rabbitmq`.
- Không xóa `rabbitmq_data` để xử lý lỗi đăng nhập thông thường.

**Lưu ý về Docker volume:** `RABBITMQ_DEFAULT_USER` và `RABBITMQ_DEFAULT_PASS` trong Compose chỉ bootstrap tài khoản khi broker được khởi tạo lần đầu. Khi volume đã có dữ liệu, thay hai biến đó không tự đổi password/user hiện tại. Dùng `rabbitmqctl add_user` hoặc `change_password` để sửa tài khoản hiện có.

### 11.6. PostgreSQL `ECONNREFUSED`, timeout hoặc không kết nối được

- Kiểm tra `Get-Service *postgres*`.
- Kiểm tra port `5432` bằng `Test-NetConnection 127.0.0.1 -Port 5432`.
- Kiểm tra host/username/password và database name trong connection URL.
- Xác nhận user có quyền `CREATEDB` nếu database chưa tồn tại.

### 11.7. PostgreSQL `28P01 password authentication failed`

Username/password không khớp với PostgreSQL đang chạy. Kiểm tra riêng từng URL trong root `.env`, ký tự URL-encode và tài khoản PostgreSQL thật. Không gửi toàn bộ `.env` hoặc password trong issue/chat.

### 11.8. `FULFILLMENT_DATABASE_URL` does not exist

`.env` root phải có `FULFILLMENT_DATABASE_URL`. Đây là biến được Fulfillment setup/app đọc bắt buộc. Chạy `npm run gateway:setup`, mở root `.env` và bảo đảm biến đã được điền; không nhầm `.env` root với file `.env` trong thư mục service.

### 11.9. `SEED_ADMIN_PASSWORD` hoặc `SEED_DEMO_PASSWORD` còn placeholder

Hai seed password mặc định được tự sinh một lần trong root `.env`; có thể đặt thủ công trước lần setup đầu nếu cần.

### 11.10. `EADDRINUSE` — port đã được sử dụng

Kiểm tra process đang giữ các port:

```powershell
Get-NetTCPConnection -State Listen |
  Where-Object { $_.LocalPort -in 3000,3101,3102,3103,3104,3105,3106,3107,3108 } |
  Select-Object LocalAddress, LocalPort, OwningProcess
```

Xem process trước khi dừng:

```powershell
Get-Process -Id <PID>
```

Không kill process nếu chưa xác định nó thuộc ứng dụng nào.

### 11.11. Smoke test PASS nhưng API nghiệp vụ trả 404

Smoke test health/upstream và route catalog không chứng minh tất cả endpoint nghiệp vụ đã implement. Kiểm tra:

```powershell
Invoke-RestMethod "http://127.0.0.1:3000/api/v1/_gateway/routes" |
  ConvertTo-Json -Depth 10
```

Đối chiếu `upstreamSourceStatus`/trạng thái triển khai và hỏi service owner nếu route chỉ là `policy-only` hoặc `smoke-only`.

### 11.12. Quên mật khẩu local hoặc email reset password không đến

Notification Service đã có SendGrid adapter nhưng Identity reset-password chưa được nối với consumer/handler nên hiện chưa gửi reset email. Trong local development, `NODE_ENV=development` và `ALLOW_DEV_RESET_TOKEN=true` có thể làm Identity trả token trong `development.resetToken` đối với tài khoản hợp lệ. Chỉ dùng local; production phải đặt `ALLOW_DEV_RESET_TOKEN=false`.

### 11.13. Migration hoặc database không đồng bộ

Không tự sửa/đổi tên migration đã áp dụng, không xóa database hoặc volume để né lỗi. Ghi lại service, migration name, log lỗi và nhờ người phụ trách service xử lý bằng migration mới/đúng quy trình.

---

## 12. Các lệnh dùng hằng ngày

| Việc cần làm | Lệnh |
|---|---|
| Cập nhật code đã clone | `git pull` |
| Cài dependencies theo lockfile | `npm ci` |
| Merge env và sinh secret JWT/service/RabbitMQ | `npm run gateway:setup` |
| Khởi động RabbitMQ | `npm run docker:up` hoặc `docker compose up -d --wait rabbitmq` |
| Kiểm tra Docker Engine | `docker info` |
| Kiểm tra RabbitMQ port | `Test-NetConnection 127.0.0.1 -Port 5672` |
| Setup topology riêng | `npm run rabbitmq:setup` |
| Setup + khởi chạy backend dev (broker đã chạy) | `npm run start:all:dev` |
| Setup + tự khởi chạy RabbitMQ Docker + backend dev | `npm run start:all:docker:dev` |
| Kiểm tra Gateway/upstreams/Swagger | `npm run gateway:smoke` |
| Verify database/seed Identity | `npm run identity:verify` |
| Smoke test Identity | `npm run identity:smoke` |
| Kiểm tra schema Commerce | `npm run commerce:test-schema` |
| Unit test + build Identity và Gateway | `npm run check:identity:gateway` |
| Unit test + build Identity, Chat và Gateway | `npm run check:gateway-stack` |
| Unit test + build Chat | `npm run check:chat` |
| Build trước khi chạy production | `npm run build:all` |
| Khởi động toàn bộ production đã build | `npm run start:all:prod` (sau migration và `ALLOW_DEV_RESET_TOKEN=false`) |
| Nạp demo Identity + Catalog | `npm run seed:demo:all` |
| Xem log RabbitMQ | `docker compose logs -f rabbitmq` |
| Dừng RabbitMQ nhưng giữ volume | `docker compose stop rabbitmq` |
| Khởi động lại RabbitMQ đã dừng | `docker compose start rabbitmq` |
| Dừng backend | `Ctrl + C` trong terminal `start:all:dev` hoặc `start:all:docker:dev` |

Không chạy `docker compose down -v` trừ khi nhóm chủ động muốn xóa volume RabbitMQ. Thao tác có `-v` có thể xóa dữ liệu broker đã lưu.

---

## 13. Quy tắc an toàn khi làm việc nhóm

- Không commit hoặc gửi công khai root `.env`.
- Không chia sẻ PostgreSQL password, RabbitMQ password, JWT secret, `DATA_ENCRYPTION_KEY`, service token, access token hoặc refresh token.
- Mỗi thành viên dùng credential local riêng; chỉ chia sẻ file mẫu, không chia sẻ `.env` đã điền bí mật.
- Không đưa `SERVICE_TOKEN_*`, database credentials hoặc RabbitMQ credentials vào Frontend.
- Không tự xóa database, Docker volume hoặc reset dữ liệu đang được sử dụng chung.
- Không thay `DATA_ENCRYPTION_KEY` khi Identity đã có dữ liệu mã hóa.
- Chỉ bật `ALLOW_DEV_RESET_TOKEN=true` trong local development.
- Ưu tiên user RabbitMQ riêng như `nexus_app`, không dùng `guest` làm tài khoản ứng dụng lâu dài.
- Khi phát realtime, chỉ gửi dữ liệu cần thiết và không gửi bí mật/PII không liên quan.

---

## 14. Tài liệu và trang tham khảo

### File cần kiểm tra trong repository

- `package.json` — danh sách scripts setup/start/test/build.
- `.env.all.example` — template môi trường local tổng hợp.
- `.env.rabbitmq.example` — template cấu hình RabbitMQ.
- `docker-compose.yml` — định nghĩa RabbitMQ container, ports và volume.
- `tools/start-all.cjs` — khởi chạy tám tiến trình và phân phối env cho từng service.
- `tools/setup-topology.cjs` — khai báo RabbitMQ topology.
- `README.md` — hướng dẫn chung của repository.

### Trang cài đặt chính thức

- Git for Windows: <https://git-scm.com/install/windows>
- Node.js LTS: <https://nodejs.org/en/download/>
- npm: <https://docs.npmjs.com/downloading-and-installing-node-js-and-npm/>
- PostgreSQL Windows: <https://www.postgresql.org/download/windows/>
- WSL: <https://learn.microsoft.com/windows/wsl/install>
- Docker Desktop Windows: <https://docs.docker.com/desktop/setup/install/windows-install/>
- Docker Desktop WSL 2 backend: <https://docs.docker.com/desktop/features/wsl/>
- RabbitMQ: <https://www.rabbitmq.com/docs>
- Swagger Gateway local: <http://localhost:3000/api/docs>

---

## 15. Cập nhật Gateway ngày 22/11/2026

### Phạm vi route và authorization

- Gateway route resolver và Swagger dùng chung route policy/namespace trong `apps/api-gateway/src/gateway-routes.ts`; đối chiếu tự động 173/173 endpoint public có controller với policy theo đúng service + method + route shape.
- Sửa matcher PayOS `GET /payments/{orderCode}` và `POST /payments/{orderCode}/cancel`: Gateway chỉ match path segment, Commerce tự validate orderCode; Swagger dùng tên `orderCode`, kiểu string, ví dụ hợp lệ và request body cancel optional.
- Gỡ alias cũ `/api/v1/auctions-service/*`; giữ path canonical `/api/v1/auctions/*` và alias tương thích `/api/v1/auction/*`.
- Tiếp tục giữ Reporting event-ingest/consumer/restart/rebuild ngoài Gateway public vì controller hiện không có guard; giữ các endpoint `/internal/*`, upstream health và scheduler metrics ở private service network.
- Không expose Catalog SKU snapshot hoặc Fulfillment reservation/allocation nội bộ qua Gateway. Tài liệu phân biệt endpoint thật đang tồn tại với giới hạn xác thực service-to-service.

### Khởi động và kiểm tra

`start:all:dev` và `start:all:docker:dev` setup Gateway, tám upstream và topology broker trước khi chạy. `tools/start-all.cjs` đã sắp thứ tự process thành tám upstream trước, Gateway sau cùng. Lệnh này không đợi readiness tự động. `gateway:setup` đồng bộ `FULFILLMENT_API_TOKEN` với `SERVICE_TOKEN_COMMERCE`; khi start all, token chỉ được chuyển tới process Commerce và Fulfillment để client/guard dùng chung một credential.

```powershell
npm run check:gateway-stack
npm run gateway:smoke
```

`check:gateway-stack` chạy unit test và build Identity, Chat và Gateway; `check:identity:gateway` vẫn được giữ để kiểm tra riêng Identity + Gateway. `gateway:smoke` cần Gateway và upstream đang chạy; smoke test kiểm tra metadata Swagger, route catalog, quyền broker diagnostics và upstream probes.

Chi tiết route thực tế, HTTP method, quyền và trạng thái upstream xem tại `GET /api/v1/_gateway/routes`, Swagger Gateway và `apps/api-gateway/src/gateway-routes.ts`.

---

## Checklist hoàn tất cho thành viên mới

- [ ] Git, Node.js thỏa engine constraints (`>=22.22.3 <23`, `>=24.15.0 <25` hoặc `>=26.0.0`) và npm cài thành công.
- [ ] PostgreSQL đang chạy và port `5432` truy cập được.
- [ ] WSL 2 cài thành công; Windows đã restart nếu được yêu cầu.
- [ ] Docker Desktop cài xong, Engine running; `docker info` có phần Server.
- [ ] `npm ci` thành công.
- [ ] Root `.env` đã được tạo từ `.env.all.example` và điền credential local.
- [ ] `FULFILLMENT_DATABASE_URL`, seed passwords và `RABBITMQ_URL` không còn placeholder.
- [ ] RabbitMQ container running; port `5672` truy cập được.
- [ ] User `nexus_app` có quyền trên vhost `/`.
- [ ] `npm run rabbitmq:setup` thành công.
- [ ] `npm run start:all:dev` khởi động đủ tám service nghiệp vụ và API Gateway.
- [ ] `npm run check:gateway-stack` chạy thành công unit test + build Identity, Chat và Gateway trước khi merge.
- [ ] Gateway health, upstreams và Swagger truy cập được.
- [ ] Đã hiểu REST Base URL và WebSocket endpoint `/realtime`.
- [ ] Đã hiểu Realtime hiện dùng WebSocket native, không phải Socket.IO.
- [ ] Chỉ chạy `npm run seed:demo:all` khi thực sự cần demo data.
