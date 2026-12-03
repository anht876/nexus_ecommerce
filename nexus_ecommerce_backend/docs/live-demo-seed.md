# Live demo seed

Use this command after all service migrations and deployed services are ready:

```bash
DEMO_SEED_CONFIRM=I_UNDERSTAND_DEMO_DATA npm run seed:demo:deploy
```

PowerShell:

```powershell
$env:DEMO_SEED_CONFIRM = 'I_UNDERSTAND_DEMO_DATA'
npm run seed:demo:deploy
```

## What it seeds

The command runs idempotent demo seeders in this order:

1. Commerce reference data.
2. Identity demo buyer, seller, and admin fixtures.
3. Catalog products, images, SKU stock, and active status.
4. Backend promotions (`NEXUS10`, `SHIP30`, and expired `WELCOME20`).
5. Auctions and bids.
6. Commerce orders and payment scenarios.
7. Fulfillment shipment scenarios.

It stops on the first failure. Rerunning reconciles records owned by documented demo keys; it does not reset unrelated records or run automatically during production startup.

## Required variables

Set these in the backend deployment environment before running the command:

```text
IDENTITY_DATABASE_URL
CATALOG_DATABASE_URL
COMMERCE_DATABASE_URL
AUCTION_DATABASE_URL
FULFILLMENT_DATABASE_URL
IDENTITY_API_BASE_URL
CATALOG_API_BASE_URL
FULFILLMENT_API_BASE_URL
SEED_ADMIN_EMAIL
DATA_ENCRYPTION_KEY
SEED_ADMIN_PASSWORD
SEED_DEMO_PASSWORD
DEMO_SEED_CONFIRM
```

The catalog seeder also needs reachable service URLs and an admin login. Configure `IDENTITY_API_BASE_URL`, `CATALOG_API_BASE_URL`, `FULFILLMENT_API_BASE_URL`, `SEED_ADMIN_EMAIL`, and `SEED_ADMIN_PASSWORD` when deployed URLs or credentials differ from defaults. Never copy backend secrets into frontend environment files.

Run migrations first. The deploy seed requires existing Identity, Catalog, Commerce, Auction, Fulfillment, and RabbitMQ setup. It does not perform migrations.

## Frontend live mode

Configure the frontend deployment with public API values only:

```text
VITE_COMMERCE_MODE=live
VITE_COMMERCE_API_URL=https://<api-domain>
VITE_IDENTITY_API_URL=https://<api-domain>
VITE_CATALOG_API_URL=https://<api-domain>
```

Do not put database URLs, encryption keys, service tokens, or seed passwords in frontend `.env` files.

## Read-only smoke checks

After the command succeeds, verify through the deployed API and UI:

- Catalog returns 30 seeded products with `ACTIVE` status.
- Inventory reports available stock for seeded SKUs.
- Public vouchers include active `NEXUS10` and `SHIP30`; expired `WELCOME20` is not public.
- Auction list includes scheduled, active, and ended demo auctions with bids.
- Demo buyer order history contains seeded order/payment states.
- Shipment list contains ready, in-transit, and delivered scenarios.
