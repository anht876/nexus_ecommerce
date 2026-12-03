# Project Nexus — Event Bus & Event Registry Library (`@nexus/event-bus`)

Thư viện dùng chung cung cấp chuẩn **Event Envelope** và **Event Registry** quản lý phiên bản cho toàn bộ 8 microservices của Project Nexus trao đổi dữ liệu không đồng bộ qua RabbitMQ.

---

## 1. Cấu trúc Event Envelope chuẩn

Mọi thông điệp truyền qua RabbitMQ đều phải tuân theo cấu trúc Envelope chuẩn:

```typescript
export interface EventEnvelope<T = unknown> {
  readonly eventId: string; // UUID v4 duy nhất cho mỗi lần phát ra, dùng làm idempotency key
  readonly eventType: string; // Tên sự kiện (PascalCase, e.g. 'BidPlaced', 'OrderPaid')
  readonly eventVersion: number; // Phiên bản schema (1, 2, 3...)
  readonly producer: string; // Service phát hành (e.g. 'auction-service')
  readonly timestamp: string; // Thời gian xảy ra chuẩn ISO 8601 UTC
  readonly traceId: string; // Trace identifier (UUID hoặc W3C Trace Context)
  readonly payload: T; // Dữ liệu nghiệp vụ được validate bằng Zod schema
}
```

### Quy tắc `producer` và `timestamp`

- `producer` phải là tên của một trong 8 service trong monorepo (`api-gateway`, `identity-service`, `catalog-service`, `commerce-service`, `auction-service`, `fulfillment-service`, `notification-service`, `reporting-service`). Giá trị khác sẽ bị từ chối khi publish và bị đẩy vào DLQ khi consume.
- `timestamp` phải là chuẩn ISO 8601 UTC với hậu tố `Z` (ví dụ `2026-10-18T13:00:00Z`). Chuỗi có offset như `+07:00` sẽ bị từ chối.

### Quy tắc tiền tệ (money)

- Số tiền trong payload luôn là **chuỗi decimal** khớp regex `^\d+(\.\d{1,2})?$` (ví dụ `"1500000"`, `"499.99"`), không dùng số float. Trong DB dùng DECIMAL.
- `currency` là trường **bắt buộc**, không có giá trị mặc định. NEEDS CONFIRMATION: SRS chưa định nghĩa tiền tệ của hệ thống; không tự đặt default (đã gỡ `.default('VND')` khỏi BidPlaced, Outbid, AuctionWon, OrderPaid v1).

---

## 2. Hướng dẫn thêm Event mới vào Registry

### Bước 1: Định nghĩa Payload Schema bằng Zod

Tạo file schema tương ứng trong service của bạn hoặc trong `libs/event-bus/src/schemas/events/`:

```typescript
// libs/event-bus/src/schemas/events/product-created.event.ts
import { z } from 'zod';
import type { EventDefinition } from '@nexus/event-bus';

export const ProductCreatedPayloadV1Schema = z.object({
  productId: z.string().uuid(),
  sellerId: z.string().uuid(),
  name: z.string().min(2),
  // Money: decimal string, never float
  price: z.string().regex(/^\d+(\.\d{1,2})?$/),
  currency: z.string().min(1),
  createdAt: z.string().datetime(),
});

export type ProductCreatedPayloadV1 = z.infer<
  typeof ProductCreatedPayloadV1Schema
>;

export const ProductCreatedV1Definition: EventDefinition<ProductCreatedPayloadV1> =
  {
    eventType: 'ProductCreated',
    eventVersion: 1,
    producer: 'catalog-service',
    schema: ProductCreatedPayloadV1Schema,
    description: 'Emitted when a new product is added to the catalog.',
  };
```

### Bước 2: Đăng ký vào Event Registry

Trong mã khởi tạo module hoặc service:

```typescript
import { defaultEventRegistry } from '@nexus/event-bus';
import { ProductCreatedV1Definition } from './schemas/events/product-created.event.js';

// Đăng ký schema vào registry
defaultEventRegistry.register(ProductCreatedV1Definition);
```

---

## 3. Cách sử dụng

### Phía Producer (Publish Event)

Sử dụng `createEvent(...)` để tự động gán `eventId`, `timestamp`, `traceId`, kiểm tra bảo mật và validate payload:

```typescript
import { defaultEventRegistry } from '@nexus/event-bus';

const eventEnvelope = defaultEventRegistry.createEvent({
  eventType: 'ProductCreated',
  eventVersion: 1,
  producer: 'catalog-service',
  payload: {
    productId: '10000000-0000-4000-8000-000000000001',
    sellerId: '20000000-0000-4000-8000-000000000001',
    name: 'Mechanical Keyboard',
    price: '1200000',
    currency: 'VND',
    createdAt: new Date().toISOString(),
  },
  // traceId: 'optional-trace-id' (tự sinh UUID nếu bỏ trống)
});

// Chuyển thành JSON và gửi vào RabbitMQ Exchange
// Routing key chuẩn: {domain}.{EventType} (không chứa version)
const messageBuffer = Buffer.from(JSON.stringify(eventEnvelope), 'utf8');
channel.publish('nexus.events', 'catalog.ProductCreated', messageBuffer);
```

### Phía Consumer (Receive & Parse Event)

Khi nhận message từ RabbitMQ queue, sử dụng `parseEvent(...)`:

```typescript
import {
  defaultEventRegistry,
  UnknownEventError,
  UnsupportedEventVersionError,
  EventPayloadValidationError,
} from '@nexus/event-bus';

async function onMessage(msg: amqplib.ConsumeMessage) {
  try {
    const rawContent = msg.content;
    const envelope = defaultEventRegistry.parseEvent(rawContent);

    // Xử lý idempotency bằng envelope.eventId
    const isProcessed = await checkIdempotency(envelope.eventId);
    if (isProcessed) {
      channel.ack(msg);
      return;
    }

    // Xử lý nghiệp vụ theo eventType và eventVersion
    switch (envelope.eventType) {
      case 'ProductCreated':
        await handleProductCreated(envelope.payload);
        break;
      // ...
    }

    channel.ack(msg);
  } catch (error) {
    if (
      error instanceof UnknownEventError ||
      error instanceof UnsupportedEventVersionError ||
      error instanceof EventPayloadValidationError
    ) {
      // Lỗi hợp đồng hoặc không nhận diện được schema: Đẩy vào Dead Letter Queue (DLQ)
      console.error(`Unprocessable event: ${error.message}`);
      channel.nack(msg, false, false); // requeue = false -> RabbitMQ sẽ chuyển vào DLX / DLQ
    } else {
      // Lỗi tạm thời (DB down, timeout...): Requeue để retry
      channel.nack(msg, false, true);
    }
  }
}
```

---

## 4. Quy tắc Tương thích ngược (Backward Compatibility)

1. **Non-breaking Changes (Giữ nguyên Version)**:
   - Chỉ được phép **thêm trường mới tùy chọn (`.optional()`)** hoặc có giá trị mặc định (`.default(...)`).
   - Consumer phiên bản cũ sẽ tự động bỏ qua (strip) trường mới này một cách an toàn mà không làm lỗi ứng dụng.
2. **Breaking Changes (Bắt buộc tăng `eventVersion + 1`)**:
   - Xóa bỏ trường hiện có.
   - Đổi tên trường.
   - Chuyển trường optional thành required.
   - Thay đổi kiểu dữ liệu của trường (e.g. `string` -> `number`).
   - Khi có breaking change, đăng ký schema mới với `eventVersion: 2`. Producer và Consumer sẽ chuyển đổi dần theo phiên bản mới.

---

## 5. Quy tắc Bảo mật Dữ liệu

Event Bus tự động chặn các trường nhạy cảm trong payload trước khi message được gửi đi:

- Mật khẩu (`password`, `password_hash`, `passwordHash`)
- Token bí mật (`token`, `access_token`, `refresh_token`, `secret`, `jwt`)
- Thẻ tín dụng (`card_number`, `cvv`, `cvc`, `pin`)
- CCCD thô (`identity_number_ciphertext`, `identityNumberCiphertext`)
- Reset token, kể cả dạng đã mã hóa (`reset_token_encrypted`, `resetTokenEncrypted`)

Nếu payload chứa các trường trên, `createEvent` sẽ ném ngoại lệ `SensitiveDataDetectedError`.

Để ghi log hoặc lưu event log mà không làm rò rỉ dữ liệu nhạy cảm, dùng `maskSensitiveData(...)` — thay giá trị của trường nhạy cảm bằng `[REDACTED]` mà không làm thay đổi object gốc:

```typescript
import { maskSensitiveData } from '@nexus/event-bus';

const safe = maskSensitiveData(eventPayload);
console.log(safe); // resetTokenEncrypted -> '[REDACTED]', cardNumber -> '[REDACTED]'
```

---

## 6. Event stub (NEEDS CONFIRMATION với team sở hữu service)

Registry mặc định đăng ký **đủ 64 event** của SRS Event Message Table ở v1:

- **9 schema đầy đủ**: `BidPlaced`, `Outbid`, `AuctionWon`, `OrderPaid` (auction/commerce), `UserRegistered` (identity), `ProductCreated` (catalog, dạng stub), `ShipmentCreated` (fulfillment, dạng stub), và `MessageBrokerUnavailable` + `MessageBrokerRecovered` (System, do NEB-77 hoàn thiện contract — xem `src/schemas/events/message-broker-health.event.ts`).
- **55 stub v1** còn lại (`STUB_EVENT_DEFINITIONS` trong `src/schemas/events/stub-events.event.ts`): chỉ validate **id đối tượng chính** (ví dụ `orderId`, `auctionId`, `notificationId`...), `.passthrough()` cho phép field thừa khi consume (publish vẫn strict). Mỗi stub đều ghi chú "NEEDS CONFIRMATION with the owning service team" trong `description`.

Producer của stub theo domain: User/IAM + Reputation → `identity-service`, Catalog → `catalog-service`, Commerce → `commerce-service`, Auction → `auction-service`, Fulfillment → `fulfillment-service`, Notification → `notification-service`. Riêng 5 event **System** (`SystemConfigUpdated`, `SystemHealthCheckFailed`, `SystemHealthCheckRecovered`, `MessageBrokerUnavailable`, `MessageBrokerRecovered`) có thể do **bất kỳ service nào trong 8 service** phát (mỗi service tự phát hiện lỗi của mình): `producer` trong definition là marker metadata `ANY_NEXUS_SERVICE_PRODUCER = 'any-nexus-service'`, còn envelope vẫn chỉ chấp nhận tên service thật khi publish/consume. Riêng `SystemConfigUpdated` giữ ghi chú "Producer NEEDS CONFIRMATION" vì SRS chưa định nghĩa service phát.

Hai event broker-health (đã bỏ cờ `stub` từ NEB-77) chỉ mang mã lỗi ngắn ở trường `reason` (UPPER_SNAKE_CASE, tối đa 64 ký tự) và **không** có trường `lastError`: nguyên văn exception có thể chứa hostname, connection string hoặc credential. `brokerId` là `rabbitmq`, `serviceId` là tên service phát hiện lỗi, mọi mốc thời gian là ISO 8601 UTC (`Z`). Domain routing key của chúng là `system` — luôn lấy qua `domainForProducer(definition.producer)`, không suy ra trực tiếp từ tên producer.

Mọi stub có cờ `stub: true` trên `EventDefinition`. Ticket nào lần đầu phát hoặc nhận một event còn là stub phải định nghĩa payload thật, bỏ cờ `stub` và được duyệt (xem CLAUDE.md).

Test `test/srs-event-coverage.spec.ts` khẳng định đủ 64 event có trong registry. Trước khi service tương ứng chính thức phát hành event, cần xác nhận lại toàn bộ trường payload với team sở hữu service và thay stub bằng schema đầy đủ (xem mục 4 về quy tắc version).
