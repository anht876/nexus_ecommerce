# Commerce database setup

Commerce owns its PostgreSQL database and connects only to that database. Do not read or write another service's database directly.

## Configure and initialize

1. Copy the `COMMERCE_DATABASE_URL` setting from `.env.commerce.example` into the monorepo root `.env` and provide the local PostgreSQL credentials.
2. Run `npm run commerce:setup`. The command creates the configured database if needed and applies pending migrations.
3. Run `npm run build:commerce` to build the Commerce service.

`npm run commerce:migrate` applies pending migrations without attempting to create the database. Both commands also apply the idempotent reference seed. `npm run commerce:seed` can apply the seed independently.

The migration runner applies SQL files from `database/commerce-migrations` in filename order. Name new files `NNN_description.sql` with a unique, zero-padded version. Each migration runs in a transaction; applied files are checksum-verified and must not be edited or renamed. Add a new migration for subsequent changes.

Migrations `006_promotion_redemption_lifecycle.sql` and `007_checkout_inventory_reservation.sql` add platform/shop campaign scope, normalized code uniqueness, checkout idempotency keys, promotion redemption states, checkout confirmation snapshots, and inventory reservation tracking. Migration `008_payment_provider_metadata.sql` adds masked provider metadata storage for payment intents. Migration `009_order_cancellation_reconciliation.sql` adds cancellation-pending state and a durable payment reconciliation queue.

The migrations create the service-owned `commerce` PostgreSQL schema, carts, and Commerce order/checkout/payment/refund/invoice/promotion/idempotency tables. TypeORM synchronization is disabled; schema changes must be made through migrations.

## NEB-47 Commerce schema

Migration `003_create_commerce_domain.sql` adds checkout sessions, orders and immutable order-item snapshots, idempotency records, payments, provider webhook events, refunds, invoices, promotions and redemptions, order status history, and transactional outbox records. Catalog and Identity identifiers are stored as UUID snapshots/references without cross-service database foreign keys.

All persisted money values are `BIGINT` whole VND amounts; percentage promotions use integer basis points (100 basis points = 1%). The `currencies` reference table records VND with zero minor-unit digits and is populated from `commerce-seed.sql`. Do not convert these values to JavaScript floating point.

Order address/product/pricing data is copied into snapshot columns at checkout/order creation. Database triggers reject changes to order monetary/address/pricing/source data and order-item snapshots; order lifecycle status can still change. Invoice snapshot data is also protected from updates.

`GET /health` executes a database query and returns HTTP 503 if Commerce cannot reach PostgreSQL. Swagger UI is available at `/api/docs`; cart endpoints and database health are documented there, including Bearer authentication for guest-cart merge.

To verify migrations and constraints against a newly created, disposable PostgreSQL database, set `COMMERCE_DATABASE_URL` in `.env` to a PostgreSQL server where the configured role may create/drop databases, then run `npm run commerce:test-schema`. The script creates a uniquely named temporary database, applies all migrations and seed data, asserts required schema/constraints and immutability behavior, then drops only the temporary database it created.

## Cart lifecycle API

Migrations `002_create_carts.sql`, `004_cart_item_price_snapshot.sql`, and `005_idempotent_cart_merge.sql` add one active cart per signed-in user or guest, last-seen VND price/product snapshots on cart lines, and an idempotent merge target. Cart rows expire after `CART_EXPIRATION_DAYS` (defaults to 7 days); adding, changing, or removing an item refreshes the expiry. A scheduled, bounded cleanup marks expired carts every minute and permanently removes expired or converted carts after `CART_EXPIRED_RETENTION_DAYS` (defaults to 30 days). The cleanup is safe to retry; deleting a cart cascades to its item rows.

Commerce validates signed-in users from the Identity JWT (`JWT_SECRET`, `JWT_ISSUER`, and `JWT_AUDIENCE`). Guest carts are created by `GET /cart` or the first item mutation without a bearer token. The response includes a random `guestCartToken` once; clients must store it securely and send it as `X-Guest-Cart-Token` on later guest requests. Only a SHA-256 hash is stored in the Commerce database.

| Method   | Path                  | Purpose                                                      |
| -------- | --------------------- | ------------------------------------------------------------ |
| `GET`    | `/cart`               | Get or create the caller's active cart                       |
| `POST`   | `/cart/items`         | Add quantity to a SKU (or create its line)                   |
| `PATCH`  | `/cart/items/{skuId}` | Set a SKU line's quantity                                    |
| `DELETE` | `/cart/items/{skuId}` | Remove a SKU line                                            |
| `POST`   | `/cart/merge`         | Merge a guest cart into the authenticated user's active cart |

The merge is transactional, revalidates every guest SKU against Catalog, adds matching SKU quantities, and carries the latest Catalog price/product snapshot. The combined quantity in the user cart must not exceed either Catalog's available stock or `CART_MAX_ITEM_QUANTITY` (defaults to 999); a stock conflict returns HTTP 409 with code `INSUFFICIENT_STOCK` and the SKU, requested quantity, and available quantity. If any SKU fails validation, the whole merge is rolled back and the guest cart remains usable. On success, the guest cart is converted and linked to the user's cart. Repeating the same merge request for the same user returns that cart without adding quantities again; another user cannot claim the converted guest cart. Guest merge tokens are retained only as SHA-256 hashes and converted-cart records are purged after `CART_EXPIRED_RETENTION_DAYS`. Add and update requests validate SKU status and save the latest Catalog price/product snapshot. Cart snapshots are informational only; checkout must revalidate stock and price and call Fulfillment's inventory reservation API before payment.

## Checkout price quote and promotion redemption (NEB-COM-04 / NEB-COM-05)

`POST /checkout/quote` requires a signed-in user, an `Idempotency-Key` header (1–255 non-whitespace characters), and `{ "selectedCartItemIds": ["<cart-line-uuid>"], "promotionCode": "NEXUS10" }` (`promotionCode` is optional). Clients must send the checked cart-line IDs and must not send prices or totals. Commerce verifies the non-empty selection belongs to the buyer's active cart and prices only those lines. Reusing a key with a different selection or promotion returns HTTP 409. Commerce obtains each selected active SKU's current price and product snapshot from Catalog and stores the selected IDs and pricing snapshot in `checkout_sessions`.

Promotion code management is available through `POST`, `GET`, `GET /promotions/{id}`, `PATCH /promotions/{id}`, and `DELETE /promotions/{id}`. These endpoints require an Identity access token with the `PROMOTION.MANAGE` permission. `npm run identity:seed` adds this privilege to the ADMIN role; sign in again after seeding so the access token contains the new permission. Campaign codes are stored uppercase after trimming and are unique case-insensitively. Campaigns support `PERCENT` discounts in basis points (10000 = 100%) or `FIXED_VND`, maximum discount, minimum subtotal, start/end times, global/per-user limits, and `PLATFORM` or `SHOP` scope. VND maximum/minimum amounts are integer strings to preserve BIGINT precision. A shop campaign requires `shopId`; a platform campaign must not include one. Campaigns with redemption history cannot be deleted and should be paused instead.

At quote time, a supplied promotion code is validated and considered on its own. Without a code, Commerce considers every eligible active campaign. It applies at most one campaign: the eligible one with the greatest actual discount. A platform campaign uses the whole cart subtotal; a shop campaign uses only the subtotal of lines belonging to its shop. A shop campaign applies only when Catalog's `productSnapshot` contains the matching non-empty string `shopId`. The tie-breaker is normalized code order. Discount percentages use integer basis points and round half-up; fixed discounts are capped at the applicable subtotal and `maximumDiscountAmount`.

If the chosen campaign has a non-zero discount, quote creation and a `RESERVED` redemption are written in one transaction. Global and per-user usage checks count committed redemptions and unexpired reservations, and the campaign row is locked while checking and reserving to prevent concurrent checkouts from oversubscribing a limit. A checkout cancellation (`POST /checkout/{id}/cancel`), terminal payment failure, or quote expiry releases that reservation. A scheduled bounded job expires open checkout sessions every minute. Successful payment commits the reservation and links it to the already-`PAID` Commerce order.

The internal payment-result callback is `POST /internal/checkout-sessions/{id}/payment-result` with `X-Commerce-Payment-Secret` and `{ "result": "SUCCEEDED", "orderId": "<paid-order-uuid>" }` or `{ "result": "FAILED" }`. Configure `COMMERCE_PAYMENT_CALLBACK_SECRET` to enable it. It is not a client endpoint: the secret must be shared only with trusted payment/order infrastructure. A successful result is accepted only when the supplied order belongs to this checkout session and buyer and is already marked `PAID`. Retries for the same paid order are idempotent. This callback remains available for trusted integrations; provider-backed payments should use the signed webhook flow below, which performs the payment/order transition and checkout updates transactionally.

The current price-quote scope returns `taxAmount` and `shippingAmount` as zero with `taxStatus` and `shippingStatus` set to `DEFERRED`; the returned total is explicitly provisional (`finalTotal: false`) and is not a payable order total. Tax and shipping require their later agreed business rules and Fulfillment shipping quote integration. Quotes expire after `CHECKOUT_TIMEOUT_MINUTES` (defaults to 15). Catalog unavailability or inactive/missing SKUs fail the quote rather than using stale cart snapshots. If cart lines change while Catalog is being queried, Commerce rejects the quote and asks the client to request a new quote.

## Payment intent adapter (NEB-COM-09)

`POST /orders/{orderId}/payment-intents` requires the owning user's Identity access token, an `Idempotency-Key` header, and `{ "paymentMethod": "PAYOS" }`. Commerce reads amount and currency from the owned order; clients cannot override either. The order must be active, unpaid, unexpired, and have a positive amount. Reusing a key with the same order and payment method replays the existing attempt; reusing it with different details returns HTTP 409. A new key after a definitive failed or cancelled attempt creates the next numbered attempt.

When `PAYMENT_PROVIDER=payos`, Commerce uses `PayOSPaymentProvider` to create a payment link with a stable numeric order code, then stores that code as the provider payment reference. The response includes the checkout URL and QR payload in `maskedMetadata`. Configure `PAYOS_CLIENT_ID`, `PAYOS_API_KEY`, `PAYOS_CHECKSUM_KEY`, and a reachable PayOS API base URL in environment configuration. If `PAYMENT_PROVIDER` is unset, local/test configuration still defaults to the mock provider.

Wallet endpoints require a signed-in user:

- `GET /me/wallet` returns `availableBalance`, `heldBalance`, and `currencyCode`.
- `POST /wallet/top-up-intents` accepts `{ "amount": "100000" }` and an `Idempotency-Key` header. The amount is whole VND, supplied as a decimal string. The response contains the intent ID, status, provider reference, and payment URL (when the provider supplies one). Wallet funds are credited only after a verified success webhook.

The request accepts only a payment-method identifier. Never send or persist PAN, CVV, or provider credentials. Provider secrets belong in environment configuration or a secret manager, not source control, logs, or payment metadata. The adapter stores only allowlisted provider metadata (checkout URL and QR payload), provider reference, status, and attempt number. Amounts remain integer BIGINT strings and currency comes from the database order.

The owning buyer can query `GET /payments/{orderCode}` for the PayOS payment-link state or cancel a still-pending link with `POST /payments/{orderCode}/cancel` and an optional `{ "reason": "..." }` body. Both endpoints require an Identity access token; the order code must belong to that buyer. Cancellation updates the local payment to `CANCELLED` only after PayOS confirms cancellation and is safe to retry.

PayOS callbacks are received at `POST /payments/webhooks/payos`. Commerce verifies the PayOS webhook `signature` over its `data` using the configured `PAYOS_CHECKSUM_KEY`; `PAYMENT_WEBHOOK_SECRET` and timestamp headers are not used for PayOS. Other providers using the generic HMAC contract must send `X-Payment-Timestamp` (Unix seconds) and `X-Payment-Signature: sha256=<hex>`, calculated over `<timestamp>.<exact raw request body>`, with `PAYMENT_WEBHOOK_SECRET` configured.

Verified provider event IDs are unique per provider. A duplicate is acknowledged without reapplying state. Commerce resolves PayOS order codes to stored payment/order records, matches payment reference and amount/currency, updates payment and order status, records status history, and inserts sanitized payment/refund outbox events in one database transaction. Success commits a checkout promotion redemption; terminal failure releases an uncommitted redemption. Inventory `commit_requested` and `release_requested` events are written to the transactional outbox alongside database changes for the Fulfillment consumer. Successful order state is never downgraded by a late failure callback. Amount/currency/reference mismatches and a late success after cancellation are stored in `payment_reconciliations`, mark the provider event failed, and enqueue a reconciliation event; they are acknowledged as not applied, never as successful payment. A payment-intent timeout likewise stays pending and enters reconciliation; retrying with the same key reuses the payment ID. A different payment attempt cannot start while another attempt is pending/authorized; after a definitive failure or cancellation, a new idempotency key can create the next attempt.

## Order cancellation and refunds (NEB-COM-11)

`POST /orders/{orderId}/cancel` requires the owning buyer's access token and an `Idempotency-Key`. Unpaid/pending-payment orders can be cancelled immediately; active local payment attempts are cancelled and checkout promotion reservations are released in the same transaction. For a paid but undispatched order, Commerce moves the order to `CANCELLATION_PENDING` and requests a full refund of the remaining balance through the provider adapter. The order becomes `CANCELLED` only after the provider confirms that the full refund succeeded. A refund failure restores `PAID` or `PARTIALLY_REFUNDED`; a provider timeout leaves cancellation pending and creates a reconciliation item. Normal cancellation is denied once order status reaches fulfillment processing, shipped, completed, or another terminal state.

`POST /orders/{orderId}/refunds` requires the owning buyer's token, an `Idempotency-Key`, and `{ "reasonCode": "CUSTOMER_REQUEST", "amount": "50000" }`; amount is optional and omission requests the full remaining refundable balance. Refunds are limited to paid, undispatched orders and the sum of pending plus successful refunds cannot exceed the order total. Idempotent retries return or safely resubmit the same provider refund ID; a reused key with different amount, reason code, or reason is rejected. Refund requests persist provider reference/status/failure and sanitized reason/audit/outbox data. The API does not claim completion until the signed refund webhook reports the terminal result.

Refund callbacks use the same signature and replay protections as payment callbacks. They must match provider payment reference, refund reference, order, amount, and currency. Partial success updates payment/order payment status to `PARTIALLY_REFUNDED`; full success sets `REFUNDED`, or completes a pending cancellation as `CANCELLED`. Duplicate callbacks are idempotent; callbacks that conflict with a stored terminal refund result enter reconciliation and cannot reverse financial state. Refund failures are audited and emitted through outbox; mismatches enter reconciliation without changing financial state. Reconciliation rows and outbox events are durable handoff records for the provider/operations reconciliation consumer.

In Swagger, authorize with an Identity access token and call `POST /checkout/quote` with a unique `Idempotency-Key`. Send `{}` for automatic promotion selection or provide a code to validate one campaign.

After receiving a quote, the owning signed-in user can read it with `GET /checkout/{checkoutSessionId}` and confirm it with `POST /checkout/{checkoutSessionId}/confirm`, sending a delivery address and payment method identifier. Commerce verifies the session belongs to the signed-in user, the cart remains active and unchanged, the Catalog prices still match the quote, and any reported stock is sufficient. It then asks Fulfillment to reserve the cart using the checkout session ID as the idempotency key. A Fulfillment stock conflict cancels the checkout and releases its promotion reservation; connectivity/timeouts fail the request without reporting a successful reservation, and retrying uses the same reservation ID. The checkout stores the normalized address, payment method, totals/pricing snapshot and reservation ID/expiry.

Inventory reservations default to a 30-minute TTL (`INVENTORY_RESERVATION_TTL_MINUTES`). Checkout quote sessions retain their existing 15-minute default expiry, so cleanup may release inventory earlier. Cancelling checkout, terminal payment failure, and checkout expiry release the Fulfillment reservation. Configure `FULFILLMENT_API_URL`, `FULFILLMENT_API_TIMEOUT_MS`, and the service-to-service `FULFILLMENT_API_TOKEN`.

Commerce expects Fulfillment to implement this internal contract:

- `POST /internal/inventory/reservations` with `Authorization: Bearer <service-token>`, `Idempotency-Key: <checkoutSessionId>`, and `{ "reservationId": "<checkoutSessionId>", "checkoutSessionId": "...", "buyerUserId": "...", "ttlMinutes": 30, "items": [{ "skuId": "...", "quantity": 2 }] }`.
- Success returns `{ "data": { "reservationId": "<same checkoutSessionId>", "expiresAt": "<ISO-8601 timestamp>", "status": "RESERVED" } }`. HTTP 409 means stock could not be reserved. Repeating a request with the same reservation ID must return the original live reservation and must never reserve the same quantities twice.
- `DELETE /internal/inventory/reservations/{reservationId}` with the same service credential releases the reservation idempotently. HTTP 404 is treated as already released.

This repository does not currently contain the Fulfillment service implementation, so deploy/configure that contract before calling the confirmation endpoint in a live environment. Without `FULFILLMENT_API_TOKEN`, confirmation fails closed; no checkout is reported as inventory-reserved.

Commerce calls `GET {CATALOG_API_URL}/internal/skus/{skuId}` with a default Catalog URL of `http://catalog-service:3000` and a 3-second default timeout. The expected response is `{ "data": { "skuId": "...", "status": "ACTIVE", "unitPriceAmount": "125000", "currencyCode": "VND", "productSnapshot": { "shopId": "shop-123" }, "availableStock": 5 } }`. `unitPriceAmount` is a non-negative integer string to preserve BIGINT precision; `availableStock` is a non-negative integer and is required for cart merge. Shop-scoped promotions require the stable shop identifier in `productSnapshot.shopId`; platform promotions do not. A missing/inactive SKU is rejected; Catalog connectivity, unavailable stock data, and malformed responses fail explicitly rather than allowing an unvalidated merge. The current Catalog source implements public product/category routes and `POST /api/v1/skus/verify`, but it does not implement the internal `GET /internal/skus/{skuId}` snapshot contract described above. Thus, cart operations requiring this Commerce-specific SKU snapshot will fail until the Catalog owner adds that matching internal endpoint. Do not substitute `/skus/verify`: its request/response contract is different.

## Invoice and receipt generation (NEB-58 / NEX-COM-12)

Migration `010_invoice_generation.sql` extends `commerce.invoices` with generation lifecycle states (`PENDING`, `GENERATING`, `GENERATED`, `FAILED`, `ISSUED`, `VOIDED`), unique document number constraints, durable storage reference tracking (`storage_reference`), `generated_at` timestamp, and retry tracking (`render_attempts`, `last_render_error`). Binary document files are never retained in the PostgreSQL database.

`POST /orders/{orderId}/invoices` creates or replays an invoice request for an eligible paid order. Only the owning buyer or staff with `INVOICE.MANAGE` or `ADMIN` privileges may request or view an invoice. Calling this endpoint for an order that already has an invoice returns the existing invoice without creating duplicate invoice numbers or duplicate database records.

Document rendering executes asynchronously via `InvoiceRenderer` and persists the generated document artifact through `InvoiceStorage`. When the document artifact exists in storage:

1. The invoice transitions to `GENERATED` and sets `generated_at = NOW()`.
2. A transactional outbox event `commerce.invoice.generated` (`InvoiceGenerated`) is emitted with invoice and order reference metadata.
3. A notification request outbox event `commerce.notification.invoice_ready` is emitted to notify the buyer, including a time-limited signed download link. Notifications and `InvoiceGenerated` events are strictly prevented before the generated state is reached.

If rendering fails, the invoice transitions to `FAILED`, increments `render_attempts`, records `last_render_error`, and can be retried via `POST /invoices/{id}/retry`.

`GET /orders/{orderId}/invoices` and `GET /invoices/{id}` verify order participant permissions and return the invoice details. While generation is pending or failed, `downloadUrl` remains `null`. Once `GENERATED`, the API returns a signed download URL valid for 15 minutes. `GET /invoices/{id}/download` validates the signed URL signature and expiry (or caller bearer credentials) before streaming the document artifact.
