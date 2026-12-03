# Nexus Chat Service — Hướng dẫn tích hợp Frontend

> Chat Service cung cấp hội thoại Buyer–Seller. Frontend chỉ gọi REST qua API Gateway và kết nối WebSocket tại Gateway; không gọi trực tiếp port `3108` trong luồng bình thường.

## 1. Thành phần và luồng hoạt động

- Chat Service: NestJS app, mặc định port `3108`, global prefix `/api/v1`.
- Database: PostgreSQL riêng `nexus_manual_chat`; Chat không tạo foreign key sang database Identity/Catalog.
- Identity: Chat gọi internal route được Gateway allowlist để kiểm tra người gọi/người nhận đang `ACTIVE` và có role Buyer/Seller. Profile nội bộ chỉ trả `id`, `fullName`, `status`, `roles`, không trả email/phone.
- Catalog: khi tạo hội thoại gắn với sản phẩm, Chat lấy product qua Catalog và kiểm tra `status=ACTIVE` cùng `seller_id` đúng với người bán trong hội thoại.
- Realtime: Chat publish `chat.*` event đến Gateway bằng `SERVICE_TOKEN_CHAT`; Gateway phát cho user ID của hai thành viên. Chat không mở WebSocket riêng.

```text
Frontend REST ──> API Gateway :3000 ──> Chat Service :3108 ──> nexus_manual_chat
Frontend WS   ──> API Gateway /realtime
Chat Service  ──> Gateway internal Identity lookup / realtime publish
Chat Service  ──> Catalog public product read (chỉ khi tạo product chat)
```

## 2. Endpoint REST

Base URL local:

```text
http://localhost:3000/api/v1/chat
```

Tất cả API Chat yêu cầu `Authorization: Bearer <accessToken>`. Gateway kiểm tra JWT/session/role; Chat xác minh JWT độc lập và chỉ cho phép thành viên của đúng hội thoại thao tác.

| Method | Path | Chức năng |
|---|---|---|
| `GET` | `/conversations/unread-count` | Tổng số tin nhắn chưa đọc của user hiện tại |
| `GET` | `/conversations?page=1&limit=20&includeArchived=false&search=` | Danh sách hội thoại, số tin chưa đọc, phân trang |
| `POST` | `/conversations` | Tạo hoặc trả về hội thoại đã tồn tại |
| `GET` | `/conversations/:conversationId` | Chi tiết hội thoại và đối tác |
| `GET` | `/conversations/:conversationId/messages?limit=50&before=` | Lịch sử tin nhắn, trang mới nhất trước; `before` là message UUID cursor |
| `POST` | `/conversations/:conversationId/messages` | Gửi tin nhắn text hoặc emoji Unicode |
| `POST` | `/conversations/:conversationId/messages/attachments` | Gửi tối đa 5 ảnh/tệp trong một message (`multipart/form-data`) |
| `GET` | `/conversations/:conversationId/messages/:messageId/attachments/:attachmentId` | Tải/xem tệp riêng tư; chỉ thành viên hội thoại |
| `POST` | `/conversations/:conversationId/products` | Gửi thẻ sản phẩm Catalog để tư vấn ngay trong chat |
| `GET` | `/conversations/:conversationId/presence` | Online / hoạt động gần nhất của người đối thoại |
| `GET` | `/conversations/:conversationId/calls/ice-servers` | Lấy cấu hình STUN/TURN cho WebRTC |
| `POST` | `/conversations/:conversationId/calls` | Bắt đầu gọi thoại khi cả hai bên đủ điều kiện |
| `GET` | `/conversations/:conversationId/calls/:callId` | Đọc trạng thái cuộc gọi |
| `POST` | `/conversations/:conversationId/calls/:callId/accept` | Chấp nhận cuộc gọi đến |
| `POST` | `/conversations/:conversationId/calls/:callId/decline` | Từ chối cuộc gọi đến |
| `POST` | `/conversations/:conversationId/calls/:callId/cancel` | Người gọi hủy khi đang đổ chuông |
| `POST` | `/conversations/:conversationId/calls/:callId/end` | Kết thúc cuộc gọi đã kết nối |
| `POST` | `/conversations/:conversationId/calls/:callId/signal` | Chuyển tiếp WebRTC offer/answer/ICE candidate |
| `POST` | `/conversations/:conversationId/read` | Đánh dấu các tin nhắn đến là đã đọc |
| `POST` | `/conversations/:conversationId/archive` | Ẩn hội thoại với user hiện tại |
| `DELETE` | `/conversations/:conversationId/archive` | Bỏ ẩn hội thoại của user hiện tại |
| `POST` | `/conversations/:conversationId/close` | Đóng hội thoại cho cả hai bên |
| `POST` | `/conversations/:conversationId/reopen` | Mở lại hội thoại |
| `POST` | `/conversations/:conversationId/block` | Chặn gửi tin nhắn trong hội thoại |
| `DELETE` | `/conversations/:conversationId/block` | Gỡ chặn do chính user hiện tại tạo |
| `PATCH` | `/conversations/:conversationId/messages/:messageId` | Sửa message của chính mình trong 15 phút |
| `DELETE` | `/conversations/:conversationId/messages/:messageId` | Thu hồi message của chính mình |

### 2.1. Tạo hội thoại chung

```http
POST /api/v1/chat/conversations
Authorization: Bearer <accessToken>
Content-Type: application/json
```

```json
{
  "participantId": "<other-user-uuid>"
}
```

### 2.2. Tạo hội thoại từ một sản phẩm

```json
{
  "participantId": "<seller-user-uuid>",
  "productId": "<active-product-uuid>"
}
```

`participantId` là người đối thoại. `productId` tùy chọn. Khi có `productId`, Chat lấy seller ID chính thức từ Catalog; không tin seller ID do Frontend tự gửi. Mỗi cặp Buyer–Seller có một hội thoại `GENERAL` và tối đa một hội thoại cho mỗi Product.

Nếu tài khoản có đồng thời hai role `BUYER` và `SELLER`, gửi thêm `asRole` để chọn vai trò trong hội thoại:

```json
{
  "participantId": "<other-user-uuid>",
  "asRole": "BUYER"
}
```

Giá trị hợp lệ của `asRole`: `BUYER` hoặc `SELLER`. Trường này không thể cấp role mà tài khoản không có.

### 2.3. Gửi message và retry an toàn

```json
{
  "content": "Xin chào, sản phẩm còn hàng không?",
  "clientMessageId": "web-<stable-unique-id>"
}
```

- `content`: plain text/Unicode, sau trim phải không rỗng, tối đa 5.000 ký tự. Emoji gửi trực tiếp trong chuỗi Unicode, ví dụ `"content": "👋 😊 👍"`.
- `messageType`: tùy chọn `TEXT` (mặc định) hoặc `EMOJI`. `EMOJI` chỉ là kiểu hiển thị; server không thực thi HTML hay nội dung rich text.
- `clientMessageId`: khuyến nghị gửi cho mỗi message. Dùng lại cùng ID khi retry một request bị timeout; Chat bảo đảm không tạo message trùng trong cùng conversation/sender.
- Không gửi HTML với kỳ vọng server sẽ render. Frontend phải hiển thị `content` như text, không đưa vào `dangerouslySetInnerHTML`.

Response được bọc theo envelope chung của Nexus:

```json
{
  "data": {
    "message": {
      "id": "<message-uuid>",
      "conversationId": "<conversation-uuid>",
      "senderId": "<sender-user-uuid>",
      "content": "Xin chào, sản phẩm còn hàng không?",
      "createdAt": "2026-11-19T05:00:00.000Z"
    },
    "created": true
  },
  "meta": { "requestId": "<request-id>" },
  "error": null
}
```

Khi `clientMessageId` đã tồn tại, API trả lại message cũ và `created=false`.

### 2.4. Gửi ảnh và tệp

Gửi `multipart/form-data` qua Gateway. Tên field tệp bắt buộc là `files`; có thể lặp field này tối đa 5 lần. `caption` và `clientMessageId` là tùy chọn.

```http
POST /api/v1/chat/conversations/<conversationId>/messages/attachments
Authorization: Bearer <accessToken>
Content-Type: multipart/form-data
```

Giới hạn hiện tại: tối đa 5 tệp/message, 10 MiB/tệp, tổng 25 MiB/request. Định dạng được chấp nhận: JPEG, PNG, GIF, WebP, AVIF, PDF, DOCX, XLSX, PPTX, TXT và CSV. Backend kiểm tra chữ ký nội dung (magic bytes) với nhóm ảnh/PDF/Office, không tin MIME type do trình duyệt tự khai báo. Tệp được lưu ngoài thư mục public, metadata trong `chat_messages.attachments`; response không trả `storageKey`.

Response message có `messageType: "ATTACHMENT"` và `attachments[]` gồm `id`, `originalName`, `mimeType`, `sizeBytes`, `checksum`, `isImage`, `createdAt`, `downloadPath`. Dùng `downloadPath` tương đối để tải qua Gateway; không tự ghép đường dẫn file trên máy chủ. Ảnh có thể mở inline, tài liệu được tải về. Endpoint download luôn kiểm tra JWT, membership, message chưa bị thu hồi và attachment thuộc đúng message. Khi sender thu hồi message, metadata tệp bị ẩn khỏi response và file vật lý được xóa best-effort sau khi transaction DB commit.

Ví dụ FormData phía browser:

```ts
const form = new FormData();
for (const file of selectedFiles) form.append('files', file);
form.append('caption', 'Ảnh sản phẩm thực tế');
form.append('clientMessageId', crypto.randomUUID());
await chatClient.post(`/conversations/${conversationId}/messages/attachments`, form);
```

Không tự set header `Content-Type` cho FormData trong Axios; để browser tự thêm multipart boundary. Gateway có `GATEWAY_MAX_BODY_BYTES=36700160` để chứa payload 25 MiB cùng multipart overhead.

### 2.5. Chia sẻ sản phẩm cần tư vấn

```http
POST /api/v1/chat/conversations/<conversationId>/products
Authorization: Bearer <accessToken>
Content-Type: application/json
```

```json
{
  "productId": "<catalog-product-uuid>",
  "content": "Bạn muốn tư vấn thêm về mẫu này không?",
  "clientMessageId": "product-share-<stable-unique-id>"
}
```

`productId` là UUID sản phẩm trong Catalog, không phải mã do Frontend tự tạo. Chat tải sản phẩm hiện hành từ Catalog, chỉ chấp nhận `ACTIVE`, xác minh Seller ID trùng Seller của hội thoại rồi lưu snapshot tên, thương hiệu, mô tả, giá SKU đang hoạt động thấp nhất, ảnh chính và tối đa 20 mã SKU đang hoạt động. `clientMessageId` giúp retry an toàn, tránh tạo thẻ tư vấn trùng khi request timeout. Thẻ sản phẩm trong lịch sử dùng snapshot tại thời điểm gửi để tránh mất nội dung cũ khi Catalog thay đổi; `productId`/`skuCodes` là thông tin tham chiếu, không thay thế bước kiểm tra giá/tồn kho khi mua hàng.

### 2.6. Trạng thái online / hoạt động gần nhất

```http
GET /api/v1/chat/conversations/<conversationId>/presence
```

Response trong `data` gồm `participantId`, `online`, `lastActiveAt`, `lastActiveMinutes` và `status` (`ONLINE`, `OFFLINE`, `UNKNOWN`). `online=true` khi người kia đang có ít nhất một WebSocket session đã xác thực tại Gateway. Khi socket cuối cùng ngắt, Gateway ghi thời điểm disconnect; nếu chưa từng kết nối trong vòng đời process hiện tại hoặc Gateway không phản hồi, trạng thái là `UNKNOWN` thay vì bịa ra thời gian hoạt động. `lastActiveMinutes` được làm tròn xuống theo phút và có thể là `0` khi vừa offline.

Presence hiện được giữ trong bộ nhớ Gateway: restart Gateway hoặc chạy nhiều Gateway instance không dùng chung state sẽ làm mất/không đồng bộ `lastActiveAt`. Với production nhiều instance, cần chuyển presence store sang Redis/shared store và cấu hình sticky/shared WebSocket routing.

### 2.7. Gọi thoại WebRTC

Cuộc gọi chỉ mở khi **cả Buyer và Seller đều đã gửi ít nhất 11 message chưa bị thu hồi** trong đúng hội thoại (tức là trên 10 message/người). Message text, emoji, attachment và product card đều được tính. Gọi thoại không được bật trong hội thoại đóng hoặc bị block. Server chỉ tạo vòng đời cuộc gọi, kiểm tra điều kiện, lưu trạng thái và relay signaling; âm thanh được truyền peer-to-peer bằng WebRTC ở trình duyệt, không đi qua Chat server.

Trình tự:

1. Gọi `POST /conversations/:id/calls`; API trả `callId`, `status=RINGING`, `peerId`, `expiresAt` và Gateway gửi event `chat.call.incoming` cho người nhận.
2. Người nhận gọi `POST .../calls/:callId/accept` hoặc `/decline`. Người gọi có thể gọi `/cancel` trong lúc đang đổ chuông. Mặc định cuộc gọi hết hạn sau 60 giây (`CHAT_CALL_RING_TIMEOUT_SECONDS`, cho phép 15–180 giây).
3. Chỉ sau khi `ACCEPTED`, hai bên mới lấy được `GET .../calls/ice-servers` (API sẽ từ chối trước thời điểm này), khởi tạo `RTCPeerConnection`, xin microphone bằng `getUserMedia({ audio: true })` và trao đổi SDP/ICE qua `POST .../calls/:callId/signal`.
4. Caller gửi `signalType=OFFER`, callee gửi `ANSWER`; cả hai có thể gửi `ICE_CANDIDATE`. Mỗi payload signaling tối đa 16 KiB. Chỉ cuộc gọi `ACCEPTED` mới nhận signaling.
5. Khi một bên kết thúc, gọi `POST .../calls/:callId/end`; cả hai bên xử lý `chat.call.ended` và đóng `RTCPeerConnection`, dừng các audio tracks.

Các event realtime được Gateway gửi theo cơ chế best-effort. Client nên giữ `callId` và có thể gọi `GET .../calls/:callId` để đồng bộ lại trạng thái sau khi reconnect hoặc khi không nhận được event.

`CHAT_ICE_SERVERS` là JSON array cấu hình ICE server. Mặc định local chỉ có Google STUN; STUN không đảm bảo kết nối được trên mọi NAT/firewall. Production nên cấu hình TURN có credential ngắn hạn, đặt HTTPS cho frontend (bắt buộc với `getUserMedia` ngoài localhost), và xử lý permission/microphone denied, ICE failed, network interruption, reconnect và fallback UX ở frontend. Không hard-code TURN credential trong source/frontend.

### 2.8. Phân trang lịch sử tin nhắn

Lần đầu gọi:

```http
GET /api/v1/chat/conversations/<conversationId>/messages?limit=50
```

Response có `pagination.nextBefore` là UUID của message cũ nhất trong trang. Muốn tải trang cũ hơn, truyền nguyên UUID đó:

```http
GET /api/v1/chat/conversations/<conversationId>/messages?limit=50&before=<nextBefore>
```

Khi `hasMore=false`, không còn trang cũ hơn. Không tự chuyển `nextBefore` thành timestamp.

## 3. Realtime

Kết nối cùng Gateway:

```text
ws://localhost:3000/realtime
```

Khi `open`, gửi auth frame đầu tiên:

```json
{ "type": "auth", "accessToken": "<accessToken>" }
```

Chờ frame `ready` rồi lắng nghe `frame.type === 'event'`. Với Chat, xử lý các event:

- `chat.conversation.created`
- `chat.message.created`
- `chat.message.read`
- `chat.message.updated`
- `chat.message.deleted`
- `chat.conversation.updated`
- `chat.conversation.blocked`
- `chat.conversation.unblocked`
- `chat.call.incoming`, `chat.call.accepted`, `chat.call.declined`, `chat.call.cancelled`
- `chat.call.missed`, `chat.call.ended`, `chat.call.signal`

Các event chỉ là tín hiệu cho UI biết có thay đổi và không chứa body tin nhắn đầy đủ. Ví dụ nhận `chat.message.created`, Frontend dùng `conversationId` để refetch REST. Event chỉ được phát tới user IDs là hai thành viên trong hội thoại.

Gateway realtime là best-effort, không lưu event để replay. Khi WebSocket reconnect, tab quay lại foreground hoặc nhận event thiếu, Frontend cần đồng bộ dữ liệu qua REST.

Xem [Realtime Socket Integration Guide](Realtime-socket-integration-guide.md) để biết handshake, reconnect, close code và giới hạn Gateway.

## 4. Dữ liệu và quy tắc nghiệp vụ

- `GENERAL`: một conversation không gắn sản phẩm cho mỗi cặp Buyer–Seller.
- `PRODUCT`: conversation gắn với một sản phẩm `ACTIVE` và Seller ID phải trùng chủ sở hữu sản phẩm trong Catalog.
- Chỉ Buyer/Seller active mới tạo được conversation. Người gửi và người nhận đều được lấy từ Identity; Frontend không thể giả mạo vai trò bằng `participantId`.
- Chỉ hai participant mới xem conversation/message; ID không thuộc conversation sẽ nhận `403` hoặc `404` phù hợp.
- Gửi message chỉ được phép khi conversation `OPEN` và không có participant block.
- Archive là trạng thái riêng của từng user. Khi người dùng mở lại một cuộc trò chuyện đã tồn tại, Chat tự bỏ archive chỉ ở phía người đó. Close/reopen ảnh hưởng cả hai người.
- Mark-read chỉ cập nhật message do đối phương gửi.
- Chỉ tác giả có thể sửa/thu hồi message. Sửa trong 15 phút; thu hồi thay nội dung bằng placeholder và giữ lại lịch sử để hiển thị; attachment của message đã thu hồi không thể tải xuống.
- Attachment hiện lưu trên local disk theo `CHAT_ATTACHMENT_STORAGE_DIR` (mặc định `./storage/chat-attachments`), thư mục này đã nằm trong `.gitignore`. Production cần volume bền vững/chia sẻ hoặc thay storage adapter bằng object storage; không mount thư mục này dưới static/public web root.
- Message `EMOJI` chứa Unicode plain text để Frontend hiển thị bằng emoji picker/icon cơ bản; không phải HTML/sticker package. Reaction, group chat, full-text search và notification email/push chưa nằm trong phạm vi lần cập nhật này.
- Voice call là signaling/lifecycle + browser WebRTC P2P; backend không relay audio/SFU và không ghi âm cuộc gọi.

## 5. Mã lỗi cần xử lý ở Frontend

| Code | Ý nghĩa |
|---|---|
| `CHAT_PARTICIPANT_NOT_FOUND` / `CHAT_PARTICIPANT_UNAVAILABLE` | Người đối thoại không tồn tại hoặc không còn active |
| `CHAT_ROLE_REQUIRED` / `CHAT_PARTICIPANT_ROLE_MISMATCH` | Chỉ role Buyer/Seller hợp lệ mới được ghép cặp |
| `CHAT_ACTIVE_ROLE_REQUIRED` | Hai bên đều có cả hai role; cần gửi `asRole` |
| `CHAT_PRODUCT_NOT_AVAILABLE` | Product không còn active hoặc không có seller |
| `CHAT_PRODUCT_SELLER_MISMATCH` | Seller trong hội thoại không sở hữu Product |
| `CHAT_CONVERSATION_FORBIDDEN` | User không thuộc hội thoại |
| `CHAT_CONVERSATION_CLOSED` | Hội thoại đang đóng |
| `CHAT_CONVERSATION_BLOCKED` | Một thành viên đã chặn hội thoại |
| `CHAT_MESSAGE_EMPTY` | Message rỗng hoặc chỉ chứa whitespace |
| `CHAT_MESSAGE_CURSOR_INVALID` | Cursor không tồn tại trong conversation này |
| `CHAT_MESSAGE_EDIT_WINDOW_EXPIRED` | Đã quá 15 phút để sửa message |
| `CHAT_ATTACHMENT_REQUIRED` / `CHAT_ATTACHMENT_COUNT_INVALID` | Không gửi file hoặc vượt số lượng cho phép |
| `CHAT_ATTACHMENT_TOO_LARGE` / `CHAT_ATTACHMENTS_TOTAL_TOO_LARGE` | File/request vượt giới hạn dung lượng |
| `CHAT_ATTACHMENT_TYPE_NOT_ALLOWED` | Extension không khớp chữ ký định dạng được hỗ trợ |
| `CHAT_ATTACHMENT_NOT_FOUND` | Tệp không tồn tại, không thuộc message hoặc message đã thu hồi |
| `CHAT_PRODUCT_SELLER_MISMATCH` | Sản phẩm không thuộc người bán của cuộc hội thoại |
| `CHAT_CALL_MESSAGE_THRESHOLD_NOT_MET` | Một hoặc cả hai bên chưa đủ 11 message |
| `CHAT_CALL_ALREADY_ACTIVE` / `CHAT_CALL_EXPIRED` | Hội thoại đã có cuộc gọi hoặc cuộc gọi hết thời gian đổ chuông |
| `CHAT_CALL_NOT_ACCEPTED` / `CHAT_CALL_INVALID_STATE` | Cuộc gọi chưa được chấp nhận hoặc không hợp lệ với trạng thái hiện tại |
| `CHAT_ICE_SERVERS_INVALID` | Cấu hình `CHAT_ICE_SERVERS` không phải JSON ICE server hợp lệ |

## 6. Local setup và chạy riêng Chat

Đảm bảo root `.env` đã có PostgreSQL connection URLs, `JWT_SECRET`, `JWT_ISSUER`, `JWT_AUDIENCE`, `GATEWAY_INTERNAL_BASE_URL`, `GATEWAY_INTERNAL_SECRET` và `SERVICE_TOKEN_CHAT`. Cấu hình `CHAT_ATTACHMENT_STORAGE_DIR`, `CHAT_CALL_RING_TIMEOUT_SECONDS`, `CHAT_ICE_SERVERS` và `GATEWAY_MAX_BODY_BYTES` theo mẫu `.env.all.example`; `gateway:setup` cấp giá trị mặc định cho giới hạn body của Gateway nhưng không ghi đè giá trị đã cấu hình. Chạy từ thư mục gốc backend:

```powershell
npm ci
npm run gateway:setup
npm run chat:setup
npm run build:chat
npm run start:chat
```

Lệnh `chat:setup` compile migration runner, chỉ tạo/migrate local PostgreSQL database `nexus_manual_chat`; không tự sửa DB của service khác. Nếu `CHAT_DATABASE_URL` còn để placeholder trong template, runner dùng host/username/password từ `COMMERCE_DATABASE_URL` nhưng đổi database path thành `nexus_manual_chat`. Có thể cấu hình `CHAT_DATABASE_URL` riêng nếu muốn dùng host/credential khác. Runner từ chối `NODE_ENV=production` và database host không phải loopback. `npm run chat:rollback -- --confirm` chỉ dùng khi thật sự muốn rollback migration cuối và hiểu rõ tác động dữ liệu.

Khi chạy toàn bộ backend, `npm run start:all:dev` đã tự gọi `chat:setup`, khởi động Chat trước Gateway và giữ `SERVICE_TOKEN_CHAT`/JWT verify config đúng process.

Kiểm tra riêng Chat trước khi tích hợp Frontend:

```powershell
npm run test:chat
npm run check:chat
```

`test:chat` chạy toàn bộ unit test trong `apps/chat-service/src`; `check:chat` chạy unit test trước rồi build Chat Service.

Kiểm tra:

- Chat Swagger: `http://localhost:3108/api/docs`
- Chat liveness: `http://localhost:3108/api/v1/health/live`
- Chat readiness: `http://localhost:3108/api/v1/health/ready`
- Public API qua Gateway: `http://localhost:3000/api/v1/chat/conversations`

Nếu Chat readiness không trả `database: connected`, kiểm tra `CHAT_DATABASE_URL`, PostgreSQL và migration `InitChatSchema1795069800000`.
