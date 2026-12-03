# Inventory event delivery checklist

- [x] Confirm Commerce inventory events were stranded in `commerce.outbox_events`.
- [x] Add Commerce inventory outbox relay with contract validation.
- [x] Register relay in Commerce module.
- [x] Remove competing Fulfillment inventory consumer.
- [x] Dispatch payment and inventory events through one Fulfillment subscription.
- [x] Keep release/commit idempotency names separate.
- [x] Run formatter.
- [x] Run focused payment tests.
- [x] Build Commerce and Fulfillment.
- [ ] Restart services and verify available/reserved quantities before expiry.

# Buyer Orders cancellation visibility

- [x] Keep cancelled order records for audit instead of deleting them.
- [x] Exclude persisted cancelled orders from Buyer Orders list/count.
- [x] Exclude orders with latest cancelled payment attempts from Buyer Orders list/count.
- [x] Apply cancellation visibility rule to Buyer Order detail.
- [x] Run focused Buyer Orders tests.
- [x] Run Commerce build.
- [x] Run formatter.

# Demo catalog seed inventory readiness

- [x] Confirm Catalog activation gate rejects SKUs without available inventory.
- [x] Confirm existing Fulfillment adjustment, balance, and warehouse endpoints.
- [x] Add idempotent default-warehouse inventory intake to catalog demo seed.
- [x] Resolve all seed SKU IDs before activation.
- [x] Activate products only after inventory readiness succeeds.
- [ ] Format modified files.
- [ ] Run focused tests/builds.
- [ ] Run `npm run start:all:dev` and verify seed output (blocked: local services were not running; `catalog:seed:demo` returned `fetch failed`).

# Full backend demo seed for live deployment

- [x] Inventory seed plan approved and catalog seed remains idempotent.
- [x] Audit existing Identity, Catalog, Auction, Commerce, Fulfillment seed coverage.
- [x] Confirm backend promotion schema and public voucher contract.
- [x] Add idempotent backend promotion seed for live voucher data.
- [x] Add explicit-confirmation deployment demo orchestrator.
- [x] Remove local-only assumptions from auction demo seed without weakening safety.
- [x] Document deployment seed order and required variable names.
- [x] Add package scripts for the explicit deployment demo seed.
- [x] Integrate promotion seed into `start:all:dev` without changing production startup.
- [x] Run syntax, formatter, focused builds/tests, and rerun idempotency checks.

# Fix missing default warehouse during demo startup

- [x] Confirm Fulfillment warehouse response shape.
- [x] Normalize catalog seed warehouse response and `warehouseId` field.
- [x] Run syntax/build checks.
- [ ] Restart `npm run start:all:dev` and verify catalog seed reaches product creation.

# Demo presentation image and order variety

- [x] Replace text-card image generator with deterministic realistic image manifest.
- [x] Ensure 30 catalog demo image URLs are unique and rerun-safe.
- [x] Add catalog migration for the explicit Unsplash image host allowlist.
- [x] Map eight order scenarios to eight different seeded products/SKUs.
- [x] Run `node --check` for modified seed scripts.
- [x] Run formatter and focused catalog/commerce verification.
- [x] Add rerun cleanup for documented old `demo/products/NN.svg` placeholders.
- [ ] Rerun demo seeds and confirm old placeholder images are not retained on demo products.

# Fix demo image gaps and duplicate order thumbnails

- [x] Verify the catalog manifest contained two broken Unsplash URLs.
- [x] Replace broken catalog image IDs with verified unique URLs.
- [x] Remove stale documented demo image URLs before reattaching current product images.
- [x] Include catalog primary image URLs in demo order snapshots.
- [x] Backfill image URLs on existing demo order items during seed rerun.
- [x] Update valid frontend fallback and mock fixture image URLs.
- [x] Rerun Commerce seed to backfill order image snapshots.
- [ ] Verify every Buyer Order image loads in live UI.
- [x] Rerun catalog seed; all 30 seeded products have unique images.

# Fix new Buyer Order snapshot images and seller names

- [x] Confirm Catalog internal SKU snapshot omitted primary images and seller display data.
- [x] Include primary image URL in internal Catalog SKU snapshot.
- [x] Add service-only Identity seller profile projection for Commerce.
- [x] Enrich Commerce SKU snapshots before Cart/Checkout persistence.
- [x] Prevent stale checkout snapshot fields from overriding fresh Catalog fields.
- [x] Prevent Buyer Orders from exposing raw seller IDs.
- [x] Run focused tests, formatter, and backend build.
- [x] Add controlled demo-order snapshot repair during explicit seed rerun.
- [x] Add explicit order-scoped repair command for existing test orders.
- [ ] Run order-scoped repair with confirmed order ID/number and verify live Buyer Orders UI.
- [x] Release exact legacy demo reference and archive legacy products; verify live count is 30.

# Add PayOS polling reconciliation fallback

- [x] Confirm orderCode is stored in `payments.provider_payment_id`.
- [x] Add PayOS lookup to order payment-status polling.
- [x] Add three-second timeout and swallow lookup errors.
- [x] Validate provider reference, amount, currency, and pending state.
- [x] Reuse webhook transaction logic for idempotent payment success.
- [x] Re-read local status after reconciliation.
- [x] Run focused payment tests.
- [x] Run Commerce build.
- [x] Run backend formatter.

# Add safe PayOS webhook logging

- [x] Add receipt, signature, outcome, and reconciliation logs without raw secrets or payloads.
- [x] Mask webhook event, payment reference, order, and request identifiers.
- [x] Format modified files.
- [x] Run focused webhook tests.
- [x] Run Commerce build.
