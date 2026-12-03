# Nexus Realtime Gateway — Hướng dẫn tích hợp cho các service

> Phạm vi tài liệu: API Gateway là đầu mối WebSocket duy nhất. Identity Service đã tích hợp phát sự kiện cho các thay đổi phiên đăng nhập, hồ sơ, quyền, chế độ tài khoản, yêu cầu nâng cấp Seller và reputation. Chat Service phát event `chat.*` sau khi ghi dữ liệu thành công. Các service còn lại có thể gọi endpoint nội bộ để Gateway phân phối sự kiện; không tự mở WebSocket server riêng.

## 1. Kiến trúc

```text
Browser / Frontend
    │  ws(s)://<gateway-host>/realtime
    │  1) gửi accessToken trong frame auth đầu tiên
    ▼
API Gateway — Native WebSocket (RFC 6455)
    │  xác thực token qua Identity Internal Auth Context
    │  tự lập audience theo userId và role trong DB context
    │
    ▲  POST /internal/v1/realtime/events
    │  X-Calling-Service + X-Service-Token
    │
Identity / Catalog / Commerce / Auction / Fulfillment / Notification / Reporting / Chat
```

Gateway chạy WebSocket endpoint trên cùng HTTP server/port với API Gateway, đường dẫn `/realtime`. Service không gửi event trực tiếp đến trình duyệt. Service gọi endpoint nội bộ đã xác thực; Gateway mới phân phối event đến các kết nối đang đăng nhập.

**Lưu ý giao thức:** triển khai hiện tại dùng WebSocket chuẩn RFC 6455 của Node HTTP server, không phải giao thức Socket.IO. Frontend dùng API `WebSocket` có sẵn trên trình duyệt; không dùng `socket.io-client`. Không cần cài thêm thư viện ở các service.

## 2. Kết nối từ Frontend

### URL

- Local: `ws://localhost:3000/realtime`
- Production sau TLS: `wss://<domain-gateway>/realtime`
- `Origin` của browser phải có trong danh sách `CORS_ORIGIN` của Gateway. Cấu hình nhiều origin bằng dấu phẩy.
- Reverse proxy/load balancer phía trước Gateway phải forward header `Upgrade` và `Connection: Upgrade`, hỗ trợ WebSocket và đặt idle timeout phù hợp.

### Xác thực

Kết nối WebSocket trước, sau đó gửi frame JSON đầu tiên trong vòng 5 giây:

```json
{
  "type": "auth",
  "accessToken": "<ACCESS_TOKEN>"
}
```

Giá trị `accessToken` có thể là JWT thuần hoặc chuỗi `Bearer <JWT>`. Gateway chuyển token cho Identity kiểm tra session hiện hành, trạng thái tài khoản, role và quyền. Không truyền token trong query string hoặc URL.

Khi hợp lệ, Gateway trả:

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

Client không được tự chọn room. Gateway tự đăng ký kết nối theo user ID và role được Identity xác nhận.

### Định dạng event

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

Gateway chỉ gửi event cho đúng audience. Không gửi bí mật, access token, refresh token, thông tin thanh toán nhạy cảm hoặc dữ liệu cá nhân không cần thiết trong `data`.

### Ví dụ TypeScript ở Frontend

```ts
const gatewayHttpUrl = 'http://localhost:3000';
const accessToken = '<ACCESS_TOKEN>';

const gatewayWsUrl = gatewayHttpUrl.replace(/^http:/, 'ws:').replace(/^https:/, 'wss:') + '/realtime';
const socket = new WebSocket(gatewayWsUrl);

socket.addEventListener('open', () => {
  socket.send(JSON.stringify({ type: 'auth', accessToken }));
});

socket.addEventListener('message', (message) => {
  let payload: unknown;
  try {
    payload = JSON.parse(String(message.data));
  } catch {
    return;
  }

  if (!payload || typeof payload !== 'object') return;
  const frame = payload as {
    type?: string;
    event?: { type?: string; data?: Record<string, unknown> };
    code?: string;
    data?: unknown;
  };

  if (frame.type === 'ready') {
    console.info('Realtime authenticated', frame.data);
    return;
  }

  if (frame.type === 'event' && frame.event) {
    switch (frame.event.type) {
      case 'identity.profile.updated':
        // Gọi REST GET /api/v1/me để lấy dữ liệu chính thức mới nhất.
        break;
      case 'identity.reputation.updated':
        // Gọi REST lấy reputation summary/history mới nhất.
        break;
      case 'commerce.order.status.changed':
        // Cập nhật UI đơn hàng, đồng thời có thể refetch chi tiết đơn hàng.
        break;
      default:
        break;
    }
    return;
  }

  if (frame.type === 'pong') return;
  if (frame.type === 'error') console.warn('Realtime error', frame.code);
});

socket.addEventListener('close', (event) => {
  console.info('Realtime disconnected', event.code, event.reason);
  // Khi token hết hạn/đổi session/quyền thay đổi: lấy access token mới qua REST,
  // sau đó tạo WebSocket mới và gửi auth frame mới.
});

socket.addEventListener('error', () => {
  console.warn('Realtime transport error');
});

// Có thể gửi ping ở tầng ứng dụng để kiểm tra kết nối.
const heartbeat = window.setInterval(() => {
  if (socket.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify({ type: 'ping' }));
  }
}, 25_000);

socket.addEventListener('close', () => window.clearInterval(heartbeat), { once: true });
```

Gateway trả `{"type":"pong","timestamp":"..."}` khi client gửi `{"type":"ping"}`. Client nên dừng heartbeat khi đóng socket và chỉ tạo một kết nối mới sau khi đã có access token hợp lệ.

## 3. Phát event từ một backend service

### Chuẩn bị service token

`npm run start:all:dev` đã gọi `gateway:setup` để merge các env template (bao gồm RabbitMQ) và sinh các `SERVICE_TOKEN_*` còn thiếu trong root `.env`. Nếu chạy từng service riêng, chạy `npm run gateway:setup` một lần và bảo đảm Gateway cùng service gọi có đúng token tương ứng. Không commit root `.env`.

### Endpoint nội bộ

```http
POST http://<gateway-internal-host>:3000/internal/v1/realtime/events
Content-Type: application/json
X-Calling-Service: commerce
X-Service-Token: <SERVICE_TOKEN_COMMERCE>
```

`X-Calling-Service` phải là tên service viết thường và phải có token tương ứng trong root `.env`. Giá trị `SERVICE_TOKEN_<SERVICE>` tối thiểu 32 ký tự. Gateway so sánh token an toàn và chỉ chấp nhận service nằm trong danh sách Nexus.

Không đưa service token vào frontend, log, commit hoặc file `.env` được chia sẻ công khai. Các service chạy qua `tools/start-all.cjs` nhận đúng service token của chính nó; API Gateway nhận các token để xác minh.

### Body mẫu — gửi một user cụ thể

```json
{
  "type": "commerce.order.status.changed",
  "data": {
    "orderId": "order-uuid",
    "status": "PAID"
  },
  "audience": {
    "userIds": ["buyer-user-uuid"]
  }
}
```

### Body mẫu — gửi cho người dùng có role

```json
{
  "type": "auction.bid.created",
  "data": {
    "auctionId": "auction-uuid",
    "bidId": "bid-uuid"
  },
  "audience": {
    "roles": ["ADMIN", "SUPPORT_STAFF"]
  }
}
```

### Gửi event từ NestJS/Node 22+

```ts
interface RealtimeEventInput {
  type: string;
  data: Record<string, unknown>;
  audience: {
    userIds?: string[];
    roles?: string[];
    broadcast?: boolean;
  };
}

export async function publishRealtimeEvent(input: RealtimeEventInput): Promise<void> {
  const serviceName = 'commerce'; // Đổi thành đúng service hiện tại.
  const token = process.env.SERVICE_TOKEN_COMMERCE;
  if (!token || token.length < 32) {
    throw new Error('SERVICE_TOKEN_COMMERCE is missing or too short.');
  }

  const endpoint = process.env.GATEWAY_REALTIME_EVENTS_URL
    || 'http://127.0.0.1:3000/internal/v1/realtime/events';

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-calling-service': serviceName,
      'x-service-token': token,
    },
    body: JSON.stringify(input),
    signal: AbortSignal.timeout(1_500),
  });

  if (!response.ok) {
    const responseText = await response.text().catch(() => '');
    throw new Error(`Gateway realtime publish failed: HTTP ${response.status} ${responseText}`);
  }
  await response.arrayBuffer();
}
```

Ví dụ trên dùng `commerce`; service khác phải đổi đồng thời `serviceName`, biến môi trường token và namespace event theo tên service. Trong môi trường Docker/Kubernetes, hãy cấu hình `GATEWAY_REALTIME_EVENTS_URL` bằng địa chỉ nội bộ mà service gọi được đến Gateway, không dùng `127.0.0.1` nếu Gateway ở container/pod khác.

### Quy tắc bắt buộc cho event

- `type` phải thuộc namespace service gọi endpoint: `commerce.*`, `catalog.*`, `auction.*`, `fulfillment.*`, `notification.*`, `reporting.*`, `chat.*` hoặc `identity.*`. Ví dụ service `commerce` không thể phát event `identity.sessions.revoked`.
- Tên event viết thường, gồm 2–8 phần phân cách bởi `.`, `-` hoặc `_`; tối đa 100 ký tự.
- `data` phải là JSON object, tối đa 48 KB. Gateway giới hạn frame inbound 64 KiB, tối đa 128 fragment cho một message và buffer nhận 1 MiB.
- `audience` phải có ít nhất một mục `userIds`, `roles`, hoặc `broadcast: true`.
- `userIds`: tối đa 500 ID trong một request; mỗi ID tối đa 128 ký tự.
- `roles`: tối đa 50 role code viết HOA; mỗi code tối đa 64 ký tự.
- `broadcast: true` gửi cho mọi kết nối đã xác thực. Chỉ sử dụng khi thực sự cần thông báo toàn hệ thống và đã được người phụ trách nghiệp vụ phê duyệt.
- Gateway trả `accepted`, `eventId`, `matchedConnections`. `matchedConnections = 0` nghĩa là hiện không có kết nối nào khớp audience, không có nghĩa là event bị từ chối.
- Mỗi lần publish là một lần gửi best-effort; không có lưu trữ, replay, đảm bảo exactly-once hoặc bù event khi client offline. Khi kết nối lại, frontend phải gọi REST để đồng bộ dữ liệu chuẩn.
- Gateway kiểm tra lại session và quyền theo chu kỳ 60 giây ở chế độ read-only. Việc kiểm tra này **không cập nhật `lastUsedAt`**, do đó không kéo dài `SESSION_TIMEOUT_MINUTES`; socket sẽ bị đóng nếu session hết idle timeout hoặc access token hết hạn.
- Phát event sau khi transaction nghiệp vụ commit. Không giữ transaction mở trong lúc gọi Gateway. Không để lỗi realtime làm đảo ngược một giao dịch đã commit.

## 4. Event hiện được Identity Service phát

| Event | Audience | Ý nghĩa |
|---|---|---|
| `identity.session.created` | User đã có kết nối khác | Đăng nhập hoặc refresh token rotation tạo session mới; frontend có thể refetch `/api/v1/me/sessions`. |
| `identity.session.revoked` | Một user + đúng session | Logout, refresh token rotation hoặc thu hồi một session. Gateway đóng đúng socket session đó (close code `4001`). |
| `identity.sessions.revoked` | Một user, có thể loại trừ session hiện tại | Reset/đổi mật khẩu, xóa user hoặc thu hồi toàn bộ session. Các socket bị thu hồi đóng với code `4001`. |
| `identity.authorization.changed` | User bị thay đổi quyền | Thay đổi role, trạng thái tài khoản, hoặc privilege của role. Gateway gửi event rồi đóng socket (code `4002`) để buộc xác thực lại. |
| `identity.profile.updated` | User có hồ sơ thay đổi | Frontend refetch hồ sơ qua REST. |
| `identity.address.changed` | User sở hữu địa chỉ | Tạo, sửa hoặc xóa địa chỉ; frontend refetch `/api/v1/me/addresses`. |
| `identity.account-mode.changed` | User + đúng session | BUYER/SELLER mode của session được thay đổi; các tab thuộc session khác không nhận event này. |
| `identity.seller-upgrade.requested` | ADMIN, SUPPORT_STAFF và người nộp | Có yêu cầu nâng cấp Seller mới. |
| `identity.seller-upgrade.cancelled` | ADMIN, SUPPORT_STAFF và người nộp | Người nộp hủy yêu cầu. |
| `identity.seller-upgrade.approved` | ADMIN, SUPPORT_STAFF và người nộp | Yêu cầu được duyệt; kết nối người nộp được yêu cầu xác thực lại do role thay đổi. |
| `identity.seller-upgrade.rejected` | ADMIN, SUPPORT_STAFF và người nộp | Yêu cầu bị từ chối. |
| `identity.reputation.updated` | User có reputation thay đổi | Rating, penalty, điều chỉnh điểm hoặc xử lý dispute làm thay đổi reputation. |

Các event còn lại cần được bổ sung trong service sở hữu nghiệp vụ tương ứng; không chỉnh service khác để tích hợp thay cho đồng đội.


## 5. Event được Chat Service phát

Chat Service **không mở WebSocket riêng**. Nó lưu dữ liệu trước trong database Chat, sau đó gọi endpoint nội bộ của Gateway bằng `SERVICE_TOKEN_CHAT`; Gateway phân phối event đến các kết nối đang đăng nhập của đúng hai người tham gia hội thoại. Event không chứa toàn bộ nội dung tin nhắn; Frontend dùng `conversationId`/`messageId` nhận được để gọi REST lấy dữ liệu chuẩn.

| Event | Audience | Ý nghĩa / hành động Frontend |
|---|---|---|
| `chat.conversation.created` | Buyer và Seller của hội thoại | Thêm hội thoại mới hoặc refetch danh sách `/api/v1/chat/conversations`. |
| `chat.message.created` | Buyer và Seller | Tải message mới bằng REST `/api/v1/chat/conversations/:id/messages`; event chỉ mang message ID, sender, preview và timestamp. |
| `chat.message.read` | Người gửi message đối diện | Cập nhật trạng thái đã đọc; refetch khi cần đồng bộ chính xác. |
| `chat.message.updated` | Hai người tham gia | Tin nhắn của sender đã sửa; refetch message theo conversation. |
| `chat.message.deleted` | Hai người tham gia | Tin nhắn được thu hồi; hiển thị placeholder trả về từ REST. |
| `chat.conversation.updated` | Buyer và Seller | Hội thoại được đóng hoặc mở lại. |
| `chat.conversation.blocked` / `chat.conversation.unblocked` | Người còn lại trong hội thoại | Một bên thay đổi trạng thái chặn; UI vô hiệu hóa/gỡ composer tương ứng. |
| `chat.call.incoming` | Callee | Có cuộc gọi đến; hiển thị incoming-call UI và accept/decline trước `expiresAt`. |
| `chat.call.accepted` | Caller | Người nhận đã chấp nhận; bắt đầu WebRTC offer/answer flow. |
| `chat.call.declined` / `chat.call.cancelled` / `chat.call.missed` | Người tham gia còn lại | Đóng incoming/ringing UI và hủy timer/peer connection đang chờ. |
| `chat.call.signal` | Người tham gia còn lại của call | Nhận SDP `OFFER`/`ANSWER` hoặc `ICE_CANDIDATE` để đưa vào `RTCPeerConnection`. |
| `chat.call.ended` | Người tham gia còn lại | Đóng peer connection và dừng microphone/audio tracks. |

## 6. Giới hạn của Chat realtime

- REST là nguồn dữ liệu chuẩn và lịch sử tin nhắn được lưu trong database riêng `nexus_manual_chat`; WebSocket chỉ là tín hiệu cập nhật giao diện. Nếu socket tạm thời offline hoặc Gateway không nhận được event, Frontend cần refetch REST khi reconnect/focus cửa sổ.
- Chat hỗ trợ text/Unicode emoji, ảnh/tệp đính kèm, thẻ sản phẩm và voice-call signaling. Ảnh/tệp đi qua REST multipart/download; âm thanh cuộc gọi truyền peer-to-peer qua WebRTC, Gateway không chuyển tiếp media. Frontend phải render message content như plain text, không đưa vào HTML.
- Presence được truy vấn qua `GET /api/v1/chat/conversations/:id/presence`. Gateway lưu `lastActiveAt` trong RAM của process; restart hoặc nhiều Gateway instance không chia sẻ state có thể khiến trạng thái thành `UNKNOWN`/không đồng nhất. Hệ thống nhiều instance cần Redis/shared presence store.
- Chỉ gọi được khi cả Buyer và Seller đã gửi tối thiểu 11 message chưa bị thu hồi trong cùng conversation. Các event `chat.call.*` dưới đây chỉ báo hiệu; Client vẫn phải quản lý `RTCPeerConnection`, microphone, ICE failure và reconnect.
- Mỗi cặp Buyer–Seller có một hội thoại `GENERAL` và tối đa một hội thoại theo từng Product; việc tạo hội thoại Product xác minh sản phẩm còn `ACTIVE` và seller trong Catalog phải đúng Seller của hội thoại.
- `clientMessageId` nên là ID ổn định do Frontend tạo cho mỗi lần gửi; gửi retry cùng ID để tránh tạo message trùng do mạng timeout.
- Tin nhắn được phân trang bằng cursor `nextBefore` là **message ID**, không phải timestamp. Khi lấy trang cũ hơn, gửi `before=<nextBefore>` cùng `limit`.
- Realtime publish là best-effort và chỉ diễn ra sau khi dữ liệu đã commit. Không xem `matchedConnections = 0` là lỗi lưu tin nhắn; người nhận sẽ đồng bộ qua REST.

## 7. Close code và reconnect

| Close code | Ý nghĩa | Hành động frontend |
|---|---|---|
| `4001` | Session bị thu hồi / logout / rotation | Xóa token cũ nếu đó là session hiện tại; hoặc refresh token nếu quy trình còn hợp lệ. |
| `4002` | Quyền hoặc trạng thái tài khoản thay đổi | Gọi REST kiểm tra session, refresh token nếu được phép, đăng nhập lại nếu bị từ chối. |
| `4003` | Access token hết hạn | Refresh token qua REST rồi kết nối lại bằng access token mới. |
| `1013` | Identity tạm thời không khả dụng khi Gateway kiểm tra lại session | Thử kết nối lại với backoff sau khi Identity sẵn sàng. |
| `1008` | Auth frame sai, thiếu hoặc không hợp lệ | Kiểm tra cách gửi auth frame và access token. |
| `1009` | Frame/message quá lớn | Giảm kích thước payload. |

Không tự động retry liên tục khi xác thực thất bại. Nên dùng reconnect có backoff và chỉ nối lại sau khi token đã được cấp lại hợp lệ.

## 8. Kiểm tra nhanh

1. Chạy `npm run start:all:dev`; xác nhận Gateway và Identity đã listen ở port cấu hình.
2. Đăng nhập qua REST `/api/v1/auth/login` để lấy access token.
3. Mở WebSocket `ws://localhost:3000/realtime`; gửi auth frame; đợi `ready`.
4. Thực hiện thao tác Identity có phát event, ví dụ đổi active mode hoặc cập nhật hồ sơ; xác nhận client nhận frame `event`.
5. Gọi logout/thu hồi session; xác nhận socket session tương ứng đóng với code `4001`.
6. Gọi endpoint nội bộ bằng service token hợp lệ và event đúng namespace; kiểm tra `accepted` và `matchedConnections`.
7. Thử token sai, service token sai, event namespace không đúng, Origin không nằm trong allowlist và payload lớn hơn giới hạn; các request phải bị từ chối.

## 9. Giới hạn vận hành hiện tại

- Một tiến trình Gateway giới hạn tối đa 1.000 kết nối WebSocket đang mở. Kết nối vượt ngưỡng nhận HTTP `503`; client chậm có hàng đợi gửi vượt 1 MiB sẽ bị đóng. Kết nối WebSocket và room đang được giữ trong bộ nhớ của một tiến trình Gateway. Nếu chạy nhiều Gateway replica, cần sticky session hoặc triển khai adapter/pub-sub dùng chung (Redis/NATS) trước khi scale ngang; hiện tại không có fan-out liên tiến trình.
- Event là best-effort, không thay thế outbox/event bus hoặc REST API nguồn dữ liệu. Client chậm có hàng đợi gửi vượt 1 MiB sẽ bị Gateway ngắt kết nối (code `1013`) để giới hạn bộ nhớ.
- WebSocket endpoint xác thực khi kết nối, định kỳ kiểm tra lại session/quyền qua Identity mỗi 60 giây và tự ngắt tại thời điểm `exp` trong JWT. Lần kiểm tra định kỳ dùng chế độ read-only của `JwtAuthGuard`, không cập nhật `lastUsedAt`; ping/pong cũng không gia hạn idle timeout. Người dùng vẫn phải có hoạt động REST hợp lệ trong khoảng `SESSION_TIMEOUT_MINUTES`, nếu không socket sẽ đóng khi session idle hết hạn. Frontend phải reconnect sau khi refresh token.
- Cấu hình `CORS_ORIGIN` phải chứa chính xác origin frontend; WebSocket không dựa vào CORS middleware HTTP nên Gateway kiểm tra `Origin` trực tiếp trong handshake.
