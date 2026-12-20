# Royals

Royals is the BrandX sneaker shop: a Nairobi storefront for Nike, Jordan, Adidas, New Balance, and the other brands that were on the original wall. Prices are in KES. Delivery uses the same Nairobi zones. Customers can pay with card or M-PESA through Paystack, or pay on delivery.

The legacy PHP site is archived in [`legacy/`](legacy/README.md). The running app is:

- `frontend/` — React, TypeScript, and Vite
- `backend/` — Express, TypeScript, and PostgreSQL
- `docker-compose.yml` — Postgres, API, and the storefront

The security review of the PHP app, and what replaced each issue, is in [`SECURITY.md`](SECURITY.md).

## What the shop does

- Home with featured pairs, new arrivals, recommended pairs, brand filters, and gender filters (men, women, children, unisex, casual, formal, sports)
- Search with suggestions and quick view
- Product pages with sizes, colours, stock, ratings, and optional video
- Cart, wishlist, and a four-step checkout
- Shipping zones from the original checkout, with free shipping from KES 20,000
- Paystack (card and M-PESA) with server-side pricing and verification, plus pay on delivery
- Customer accounts, order history, and messages to the shop
- Admin dashboard for products, orders, customers, ads and video, inbox, contact messages, staff accounts, and activity
- Password reset by email when SMTP is configured
- Stock counted per size and colour, with a size chart and catalog pages
- Order emails for placement, payment, and status changes, and a Paystack refund when a paid order is cancelled
- In-store till at `/pos` for cash, M-PESA, card, and split payments, with Kenyan phone numbers, 16% VAT receipts, KRA PIN fields, held sales, returns, voids, and a Nairobi daily report

The interface keeps the dark Royals palette (`#080f1a`, cyan `#00d2ff`, blue `#3a7bd5`) and the Exo typeface, with a light theme, clearer type, and a layout that works on a phone.

## Local setup

Use Node.js 22 and PostgreSQL 16.

```bash
cp .env.example .env
# Replace every change-me and replace-with value.

createdb royals || true
cd backend
npm ci
npm run migrate
SEED_ADMIN_PASSWORD='choose-a-dev-password' npm run seed
npm run dev
```

In another terminal:

```bash
cd frontend
npm ci
npm run dev
```

The storefront is at <http://localhost:5173> and proxies `/api` to <http://localhost:4000>. The seeded admin email defaults to `admin@royals.test`. The password is whatever you passed as `SEED_ADMIN_PASSWORD`. Seeding again does not change an admin that already exists.

`PAYSTACK_MOCK=true` is for local development only. Checkout then confirms a payment without calling Paystack. Production ignores that flag. With real keys, the button opens Paystack and the API verifies the transaction before the order is marked paid. If the keys are missing in production, card checkout stays off and pay on delivery still works. Till STK mock is also local only. Without Daraja credentials, the cashier records the M-PESA code from the customer phone.

## Docker

```bash
cp .env.example .env
# Set POSTGRES_PASSWORD, both JWT secrets, and SEED_ADMIN_PASSWORD.
docker compose up --build
```

The site is at <http://localhost:8080>. Postgres is on port 5432 and the API is on port 4000. The API container applies migrations and the seed on startup.

A published Grok Build app uses the same API and storefront in one process, with its own Postgres database. Session secrets are generated and stored in that database. Set `SEED_ADMIN_PASSWORD` before the first start if the admin account does not exist yet. Paystack, M-PESA, and SMTP stay off until those secrets are added.

## Tests and checks

```bash
cd backend && npm run lint && npm run typecheck && npm test && npm run build
cd frontend && npm run lint && npm run typecheck && npm test && npm run build
```

Backend tests expect PostgreSQL at `postgres://royals:royals@localhost:5432/royals_test`. GitHub Actions starts that database for you. See `.github/workflows/ci.yml`.

## Legacy files

PHP, CSS, ads, and old HTML now live in `legacy/` and are not served. `BrandX.apk` and `royals.sql` were removed from the tree because the APK was a committed binary and the dump contained customer personal data. Both can still exist in older git history.
