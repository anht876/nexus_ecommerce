# Fix inventory event delivery

## Confirmed behavior

Payment failure/cancellation releases reservation immediately. Payment success commits reservation. Commerce request events use registered PascalCase contracts and Fulfillment handles all event types from one RabbitMQ subscription.

## Changes

- Add `CommerceInventoryOutboxRelayService` to publish `commerce.outbox_events` request rows.
- Validate and mark published rows only after RabbitMQ publish succeeds.
- Remove competing Fulfillment inventory consumer.
- Dispatch `OrderPaid`, `InventoryReleaseRequested`, and `InventoryCommitRequested` in `OrderPaidConsumer`.
- Use separate processed-message consumer names for release and commit idempotency.

## Verification

- Format modified files.
- Commerce payment tests pass.
- Commerce and Fulfillment builds pass.
- Restart services and verify cancellation returns inventory before expiry.

# Hide cancelled orders from Buyer Orders

## Confirmed behavior

Cancelled order records stay in the database for audit and reconciliation, but Buyer Orders must not project them. This covers persisted `CANCELLED` orders and `PENDING_PAYMENT` orders whose latest payment attempt is `CANCELLED`.

## Changes

- Exclude cancelled order status in Buyer Orders list/count queries.
- Exclude orders with a latest cancelled payment attempt in Buyer Orders list/count queries.
- Apply the same visibility rule to Buyer Order detail queries.

## Verification

- Run focused Buyer Orders tests.
- Run Commerce build.
- Run formatter.

# Fix demo catalog seed inventory readiness

## Confirmed behavior

Catalog correctly rejects `DRAFT → ACTIVE` when any active SKU has no available Fulfillment inventory. Demo seed currently activates products before creating inventory balances, so all 30 products remain inactive with `PRODUCT_INVENTORY_NOT_READY`.

## Changes

- Extend `tools/seed-catalog-30-products.cjs` to resolve each product's active SKU IDs from Catalog detail data.
- Resolve the active default warehouse through Fulfillment inventory read API.
- Ensure each seed SKU has a target available quantity through the existing `INTAKE` adjustment API before activation.
- Read each balance first and only intake the missing quantity, so rerunning seed does not add stock repeatedly.
- Activate products only after inventory readiness is confirmed; keep Catalog's inventory gate unchanged.
- Keep auction, commerce, and shipment demo seed orchestration unchanged.

## Affected files

- `tools/seed-catalog-30-products.cjs`
- `task/plan.md`
- `task/todo.md`

## Verification

- Format the modified seed/task files using the backend formatter.
- Run focused Catalog/Fulfillment tests or builds covering inventory adjustment and activation.
- Run `npm run start:all:dev` and confirm all seed products receive inventory and activate without `PRODUCT_INVENTORY_NOT_READY`.
- Rerun the seed and confirm no duplicate intake is added when target stock already exists.

# Full backend demo seed for live deployment

## Goal

Provide one explicit, repeatable command that seeds a complete shared demo dataset for a deployed live stack: demo identities, 30 active Catalog products with Fulfillment stock, active promotions, auctions/bids, Commerce orders/payments, and shipment states.

This is a demo bootstrap command, not automatic production startup behavior. It must require an explicit confirmation flag so redeploys cannot reset demo fixtures accidentally.

## Existing seed coverage

- `tools/seed-identity-demo.cjs`: demo users, roles, addresses, seller fixtures.
- `tools/seed-catalog-30-products.cjs`: 30 products, images, SKU inventory intake, activation.
- `tools/seed-auction.cjs`: auction/bid fixtures; currently restricted to local database assumptions.
- `tools/seed-demo-order.cjs`: Commerce order/payment fixtures.
- `tools/seed-fulfillment-demo.cjs`: shipment fixtures for seeded orders.
- `tools/seed-commerce.cjs`: Commerce reference data only.

## Changes

- Add a dedicated `tools/seed-promotions-demo.cjs` to upsert active backend vouchers matching the frontend demo codes (`NEXUS10`, `SHIP30`) and an expired `WELCOME20` scenario.
- Add a dedicated `tools/seed-demo-deploy.cjs` orchestrator with explicit confirmation, configurable service/database URLs, ordered execution, clear failure output, and rerun-safe behavior.
- Make auction seed environment-driven instead of requiring the local database host/name, while preserving explicit demo-seed safety checks.
- Make identity and auction demo seed guards allow only the dedicated confirmed orchestrator in a deployed demo environment; keep ordinary production startup from seeding automatically.
- Ensure promotion seed uses the Commerce schema/business validation and does not depend on frontend mock data.
- Keep catalog inventory intake idempotent and activate products only after stock is available.
- Keep existing dev startup seed behavior separate from deploy seeding, and include promotion fixtures in `start:all:dev`; do not make `start:all:prod` run demo seed automatically.
- Add deployment documentation with required command, ordering, required variables by name only, and post-seed smoke checks.

## Ordering

1. Run database migrations/setup for Identity, Catalog, Commerce, Auction, Fulfillment, RabbitMQ, and Gateway.
2. Seed Commerce reference data and Identity demo accounts.
3. Seed Catalog products, images, SKU inventory, and ACTIVE status.
4. Seed backend promotions.
5. Seed auctions and bids after demo users/products exist.
6. Seed Commerce orders/payments.
7. Seed Fulfillment shipments after orders exist.
8. Run authenticated read-only smoke checks for product count/status, voucher list, auction list, order history, inventory availability, and shipment states.

## Safety and idempotency

- Require `DEMO_SEED_CONFIRM=I_UNDERSTAND_DEMO_DATA` for the deploy seed command.
- Never read or print secret values; error messages identify variable names only.
- Use stable business keys/codes for upserts and stable reference IDs for inventory adjustments.
- Preserve non-demo records; only update/delete records owned by the documented demo keys.
- Fail before any write when required configuration is missing.
- Do not include real customer data or payment credentials.

# Fix missing default warehouse during demo startup

## Confirmed cause

Fulfillment warehouse endpoint returns `{ warehouseId, code, name, isDefault }` as a bare array. Catalog seed expected `data.items` and `item.id`, so it discarded the real default warehouse and reported it missing.

## Change

Normalize both endpoint shapes and use `warehouseId`, while requiring `isDefault === true`. Keep warehouse creation owned by `fulfillment:setup` and avoid hardcoded IDs.

## Verification

- Run seed script syntax check.
- Build Catalog service.
- Restart local stack and confirm catalog seed logs `Warehouse: WH_001`.

# Demo presentation image and order variety

## Goal

Make deployed demo catalog and Buyer Orders presentation-ready: replace text-card placeholders with stable realistic product photography, avoid duplicate image URLs across 30 products, and assign eight different catalog products to the order status matrix.

## Changes

- Use a deterministic 30-entry Unsplash image manifest for catalog demo image references.
- Attach image references only for the documented 30 demo products; reruns skip an existing matching URL.
- Add a catalog migration for the explicit `images.unsplash.com` host; do not add frontend secrets.
- Resolve eight named seeded SKUs for demo orders and map one product to each order scenario.
- Preserve existing order source keys, numbers, payment/refund states, and fail on inconsistent existing snapshots.

## Verification

- Format modified seed and task files.
- Run `node --check` on modified CommonJS seed scripts.
- Confirm image manifest length and uniqueness.
- Run focused catalog/commerce builds and tests.

## Affected files

- `tools/seed-demo-deploy.cjs`
- `tools/seed-promotions-demo.cjs`
- `tools/seed-catalog-30-products.cjs`
- `tools/seed-auction.cjs`
- `tools/seed-identity-demo.cjs`
- `tools/seed-demo-order.cjs`
- `tools/seed-fulfillment-demo.cjs`
- `package.json`
- deployment documentation and `task/todo.md`

## Verification

- Format every modified script and task/documentation file.
- Run syntax checks for every seed script.
- Run focused Catalog, Fulfillment, Commerce promotion, and Auction tests/builds.
- Run the new orchestrator against a disposable/local demo database and then rerun it to verify idempotency.
- Run deployed-environment smoke checks without exposing credentials.
- Confirm `VITE_COMMERCE_MODE=live` frontend reads shared backend products, vouchers, orders, auctions, inventory, and shipment data.

# Fix demo image gaps and duplicate order thumbnails

## Confirmed cause

Two old Unsplash photo IDs in the catalog manifest return 404. The seed also returned early when a broken URL already existed, so reruns could not replace it. Demo order snapshots did not include product image URLs, so Buyer Orders used category fallback images and several different products rendered the same thumbnail.

## Changes

- Replace broken catalog photo IDs with verified public Unsplash IDs.
- Remove documented stale demo image URLs before attaching the current image, including previously broken IDs.
- Include each seeded product's primary image in Commerce order snapshots.
- Backfill image fields on existing demo order items during an idempotent seed rerun.
- Keep unrelated product images untouched.

# Add PayOS polling reconciliation fallback

## Goal

When buyer payment polling sees a pending PayOS payment, Commerce performs a best-effort PayOS status lookup without changing frontend, database schema, or webhook route behavior.

## Changes

- Read PayOS orderCode from `commerce.payments.provider_payment_id`.
- Call provider `getPaymentLink` only for pending PayOS payments.
- Enforce a three-second timeout and swallow provider errors so polling keeps returning local pending state.
- Validate orderCode, amount, currency, payment, and order state before applying `PAID`.
- Reuse `PaymentWebhookService.reconcilePayosPayment` transaction logic for row locking, checkout commit, history, outbox, and idempotency.
- Re-read local state after successful reconciliation.

## Verification

- Focused payment tests pass for provider success and provider failure.
- Commerce build passes.
- Formatter passes.

# Add safe PayOS webhook logging

## Confirmed cause

PayOS webhook processing had no service-level log showing receipt, signature result, processing outcome, or reconciliation reason. This made local delivery failures indistinguishable from provider-side payment delays.

## Changes

- Add Nest logger to the webhook service.
- Log provider, masked event/payment/order identifiers, event status, amount, currency, signature result, applied/duplicate flags, and reconciliation reason.
- Keep raw webhook payloads, signatures, secrets, and full identifiers out of logs.
- Preserve existing idempotent processing and reconciliation behavior.

## Verification

- Format modified TypeScript files.
- Run focused payment webhook tests.
- Run Commerce build.

# Fix order product snapshots for images and seller names

## Confirmed cause

Catalog internal SKU snapshots omitted primary product images and seller display names. Cart and Checkout persisted that incomplete snapshot, so Buyer Orders fell back to category images and raw `shopId` values.

## Changes

- Include primary Catalog image URL in internal SKU snapshots.
- Add a service-only Identity seller profile projection for Commerce using approved shop data and user display name.
- Enrich Catalog snapshots in Commerce before Cart/Checkout persistence.
- Make fresh Catalog snapshot fields win over stale checkout-line presentation fields.
- Never expose raw seller IDs as Buyer Orders seller names.

## Verification

- Focused Catalog, Catalog client, Checkout, Identity route, and Gateway tests pass.
- Backend build passes.
- Formatter passes.
- Demo seed rerun repairs only its known demo rows; arbitrary existing orders use the explicit `tools/repair-order-snapshots.cjs` command with one order ID/number and `--confirm`.
