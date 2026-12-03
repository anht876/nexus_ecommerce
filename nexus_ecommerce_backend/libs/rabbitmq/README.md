# Project Nexus — RabbitMQ Infrastructure (`@nexus/rabbitmq`)

Thư viện hạ tầng broker dùng chung cho 8 microservices: định nghĩa topology, bootstrap idempotent, publisher có confirm, và consumer base (manual ack + retry + DLQ).

---

## 1. Topology

| Thành phần              | Tên                           | Ghi chú                                 |
| ----------------------- | ----------------------------- | --------------------------------------- |
| Exchange chính          | `nexus.events`                | topic, durable, có `alternate-exchange` |
| Alternate exchange      | `nexus.events.ae`             | fanout, nhận message không có binding   |
| Queue theo dõi          | `system.unrouted`             | quorum                                  |
| Queue chính mỗi service | `{service}.events`            | quorum, DLX `{queue}.dlx`               |
| Retry exchange          | `{queue}.retry`               | direct                                  |
| Delay queue             | `{queue}.retry.{1s,5s,30s,…}` | classic, TTL cố định                    |
| DLX                     | `{queue}.dlx`                 | direct                                  |
| DLQ                     | `{queue}.dlq`                 | quorum                                  |

Tên retry/DLQ được sinh từ **tên queue gốc** (không phải service) để hai queue cùng service (ví dụ `notification-service.events` và `notification-service.event-log`) không trùng tên retry/DLQ.

Routing key chuẩn: `{domain}.{EventType}` (PascalCase, không chứa version), tạo bằng `buildRoutingKey` trong `@nexus/event-bus`. Ví dụ: `auction.BidPlaced`, `user.UserRegistered`.

Mapping queue/binding nằm ở **một file khai báo duy nhất** `libs/rabbitmq/src/topology.ts` (dễ sửa). Danh sách 64 event (`ALL_EVENTS`) được suy ra trực tiếp từ registry của `@nexus/event-bus` (NEB-13) nên không thể lệch tên event. Binding liệt kê routing key tường minh (không dùng AMQP wildcard), trừ queue `notification-service.event-log` (catch-all `#` cho NEB-72). Script `tools/setup-topology.cjs` nhân đôi dữ liệu khai báo (không import được TS); test `libs/rabbitmq/test/setup-topology-sync.spec.ts` đảm bảo hai bên luôn khớp (event, exchange, queue, binding, retry queue).

## 2. Retry (exponential backoff)

- Profile mặc định: **1s → 5s → 30s**, tối đa **3 lần**, sau đó vào DLQ.
- Profile critical (luồng quan trọng): **1s → 5s → 30s → 2m → 10m**, tối đa **5 lần**.
- Mỗi mốc là một delay queue riêng (TTL cố định theo queue, không dùng TTL theo message). Delay queue dead-letter trực tiếp về queue chính.

> ⚠️ Đường retry làm đổi thứ tự message. Consumer **không được dựa vào thứ tự giữa các event**; phải idempotent (dedupe theo `eventId`).

## 3. Chính sách giao nhận

- Queue/exchange **durable** (queue chính & DLQ dùng **quorum queue**).
- Message **persistent** (`deliveryMode: 2`).
- **Publisher confirms** cho mọi lần publish/republish.
- **Manual ack** (`noAck: false`), **prefetch** cấu hình được (mặc định 10).
- Giao nhận **at-least-once**: consumer phải idempotent qua hook `MessageIdempotency` (dùng `processed_messages` của từng service).

## 4. Cấu hình môi trường

| Biến                       | Mặc định                            | Ý nghĩa               |
| -------------------------- | ----------------------------------- | --------------------- |
| `RABBITMQ_URL`             | `amqp://guest:guest@localhost:5672` | URL kết nối           |
| `RABBITMQ_PREFETCH`        | `10`                                | Prefetch mỗi consumer |
| `RABBITMQ_RETRY_DELAYS_MS` | `1000,5000,30000`                   | Các mốc backoff (ms)  |
| `RABBITMQ_MAX_RETRIES`     | số mốc                              | Số lần retry tối đa   |

Đọc qua `loadRabbitMQConfig()`.

## 5. Dựng topology từ đầu (một lệnh)

```bash
docker compose up -d          # chạy RabbitMQ local
npm run rabbitmq:setup        # dựng exchange/queue/binding
```

Script `tools/setup-topology.cjs` idempotent — chạy lại nhiều lần an toàn.

## 6. Sử dụng

### Producer

```typescript
import { RabbitMQConnection, RabbitMQPublisher } from '@nexus/rabbitmq';
import { buildEventEnvelope, buildRoutingKey, producerDomain } from '@nexus/event-bus';

const connection = new RabbitMQConnection(process.env.RABBITMQ_URL!);
const publisher = new RabbitMQPublisher(connection);

const envelope = buildEventEnvelope({ eventType: 'BidPlaced', eventVersion: 1, producer: 'auction-service', payload: { ... } });
await publisher.publish('nexus.events', buildRoutingKey(producerDomain('auction-service'), 'BidPlaced'), envelope);
```

### Consumer

```typescript
import {
  RabbitMQConnection,
  RabbitMQPublisher,
  RabbitMQConsumer,
} from '@nexus/rabbitmq';

const connection = new RabbitMQConnection(process.env.RABBITMQ_URL!);
const consumer = new RabbitMQConsumer(
  connection,
  new RabbitMQPublisher(connection),
);

await consumer.consume({
  queue: 'auction-service.events',
  retryProfile: { name: 'default', delaysMs: [1000, 5000, 30000] },
  prefetch: 10,
  idempotency: myIdempotencyStore, // isProcessed/markProcessed theo eventId
  handler: async (envelope) => {
    // return 'ack' | 'retry' | 'deadletter'
    return 'ack';
  },
});
```

Ranh giới: `@nexus/rabbitmq` chỉ lo cơ chế broker (topology, ack/retry/DLQ). Phân loại lỗi retryable/poison và handler nghiệp vụ thuộc NEB-77.
