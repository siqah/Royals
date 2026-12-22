# Grenel Boutique

Grenel Boutique is a Nairobi shop for women’s clothes: dresses, tops, skirts, trousers, co-ords, occasion wear, outerwear, and accessories. Prices are in KES. Delivery uses the Nairobi zones. Customers can pay with card or M-PESA through Paystack, or pay on delivery. The sample catalog is there so the shop can be browsed now. The owner adds new pieces from the admin dashboard.

The legacy PHP site is archived in [`legacy/`](legacy/README.md). The running app is:

- `frontend/` — React, TypeScript, and Vite
- `backend/` — Express, TypeScript, and PostgreSQL
- `docker-compose.yml` — Postgres, API, and the storefront

The security review of the PHP app, and what replaced each issue, is in [`SECURITY.md`](SECURITY.md).

## What the shop does

- Home with featured pieces, new arrivals, recommended pieces, and collection filters for women’s clothes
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

The interface uses a light boutique layout, Libre Baskerville headings, and a layout that works on a phone.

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

## Render / object storage

For Render (or any ephemeral filesystem), configure S3-compatible object storage for uploads. When `S3_BUCKET` is set, product images/ads are uploaded to the bucket and served via `S3_PUBLIC_BASE_URL` (or the bucket URL); local disk is used otherwise.

Set these env vars on the Render service (works with Cloudflare R2, AWS S3, DigitalOcean Spaces, Backblaze B2, MinIO):

```bash
S3_BUCKET=your-bucket
S3_REGION=auto            # use your AWS region for S3 (e.g. us-east-1); "auto" is fine for R2
S3_ENDPOINT=              # required for R2/Spaces/B2/MinIO; leave empty for AWS S3
S3_ACCESS_KEY_ID=...
S3_SECRET_ACCESS_KEY=...
S3_PUBLIC_BASE_URL=https://your-public-bucket-or-cdn-url
S3_FORCE_PATH_STYLE=false # set true for MinIO/some S3-compatible providers
```

Make the bucket/objects publicly readable (or serve via CDN) because the app redirects `/api/media/:name` to the public object URL. For a single-instance Docker/VPS deploy without S3, the mounted `uploads` volume is enough.

A published Grok Build app uses the same API and storefront in one process, with its own Postgres database. Session secrets are generated and stored in that database. Set `SEED_ADMIN_PASSWORD` before the first start if the admin account does not exist yet. Paystack, M-PESA, and SMTP stay off until those secrets are added.

## Tests and checks

```bash
cd backend && npm run lint && npm run typecheck && npm test && npm run build
cd frontend && npm run lint && npm run typecheck && npm test && npm run build
```

Backend tests expect PostgreSQL at `postgres://royals:royals@localhost:5432/royals_test`. GitHub Actions starts that database for you. See `.github/workflows/ci.yml`.

## Legacy files

PHP, CSS, ads, and old HTML now live in `legacy/` and are not served. `BrandX.apk` and `royals.sql` were removed from the tree because the APK was a committed binary and the dump contained customer personal data. Both can still exist in older git history.
