# Security audit

This document records what was wrong in the legacy PHP Royals / BrandX shop and how the React, Express, and PostgreSQL app closes each issue. No live secrets are included.

## Findings and fixes

### 1. Database credentials and error leakage

`db.php` committed the InfinityFree host `sql103.infinityfree.com`, username `if0_38161163`, and database `if0_38161163_brandx`. The password variable was referenced while unset, and connection failures were printed with `die($e->getMessage())`.

**Fix:** The API reads `DATABASE_URL` and every other secret from the environment. `.env.example` lists the names only. Unhandled errors return `Something went wrong` and the database error stays in the server log.

### 2. Customer data in the SQL dump

`royals.sql` contained real customer and admin emails, phone numbers, bcrypt password hashes, plaintext remember tokens, delivery addresses, and M-Pesa phone numbers.

**Fix:** The dump was removed from the working tree. The new seed creates synthetic catalog rows and an admin user whose password comes from `SEED_ADMIN_PASSWORD`. API responses never include password hashes or refresh-token hashes. Older git history may still contain the dump and should be purged separately if a complete removal is required.

### 3. Committed Android binary

`BrandX.apk` (about 6 MB) was in the repository and linked from the header as a download.

**Fix:** The file was removed from the tree and is not offered by the new shop. It can remain in git history until that history is rewritten.

### 4. SQL injection

String-built queries ran in the cart, category and search pages, product delete, order update and delete, customer-detail pages, and the admin activity query. Some calls used `real_escape_string`, which is not a substitute for parameters. `delete_product.php` interpolated `$_GET['id']` directly.

**Fix:** All database access uses `node-postgres` placeholders (`$1`, `$2`, …). `ORDER BY` values come from a fixed map. Search text is bound as a parameter and `%` / `_` are escaped for `ILIKE`.

### 5. Cross-site scripting

`user_monitor.php` echoed `action_type` and `email` without encoding. Other pages echoed names, messages, and product fields into HTML.

**Fix:** The API responds with `Content-Type: application/json`. React renders catalog and message text as text. Uploaded HTML and SVG are rejected. Media responses send `X-Content-Type-Options: nosniff`.

### 6. Authentication and sessions

`auth.php` and `cookie.php` stored the user id and email in a non-HttpOnly cookie for 30 days, so anyone who could set that cookie was logged in. Login code queried a `customers` table that does not exist in the dump (`users` and `clients` do). Session cookies had no Secure, HttpOnly, or SameSite flags. Remember tokens were stored in plaintext. Customer, client, and admin session keys were inconsistent.

**Fix:** Passwords are hashed with bcrypt. Login uses one `users` table and a single error message for unknown emails and bad passwords. Access tokens last 15 minutes. Refresh tokens are rotated, stored only as SHA-256 hashes, and sent as HttpOnly, SameSite=Lax cookies (Secure in production). The role is loaded from the database on every request, so a token that claims `admin` does not grant admin. Bearer tokens are accepted with the same checks, including an explicit `HS256` algorithm and a required `typ`.

### 7. Missing admin authorization and open admin signup

`registeradmin.php` let anyone create an admin and start an admin session. `delete_product.php` and `delete.php` did not check an admin session; product delete was a GET. Several order, upload, and featured-product scripts also skipped the admin check. `get_stats.php` did check the session, then queried an `orders` table that the dump does not have.

**Fix:** Every `/api/admin/*` route requires an authenticated user whose database role is `admin`. There is no public admin registration. An existing admin can create another staff account. Product delete is `DELETE` only. Customer delete cannot remove the signed-in admin.

### 8. Cross-site request forgery

State-changing forms had no CSRF token. Product delete via GET was forgeable from another site.

**Fix:** Auth cookies are SameSite=Lax. Browser requests that send an `Origin` outside `CORS_ORIGINS` are rejected. CORS is an allowlist with credentials, not `*`. The Paystack webhook is the only state-changing route that skips the origin check, and it requires a valid HMAC.

### 9. Paystack verification

`paystack/config.php` held empty or placeholder keys and a localhost callback. `save_order.php` trusted a client-supplied reference and amount. `verify.php` marked an order paid from the session cart and never compared Paystack’s charged amount, currency, or reference with the order. There was no webhook signature check, and initialization logged the full customer payload.

**Fix:** The server prices the cart from current product rows and the selected Nairobi zone. The client amount is ignored. Initialize creates a pending payment for that total. Verify calls Paystack and accepts the payment only when the status is success, the currency is KES, the reference matches, and the amount in kobo equals the stored total. The webhook checks `x-paystack-signature` with HMAC-SHA512 and `timingSafeEqual`, then applies the same amount check. Fulfillment is idempotent. `PAYSTACK_MOCK=true` is ignored when `NODE_ENV=production`. Keys are read from `PAYSTACK_SECRET_KEY` and `PAYSTACK_PUBLIC_KEY`. The public config endpoint returns only the public key.

### 10. Uploads and command execution

`uploadvideo.php` had no authentication, kept the original filename, trusted the extension, allowed 500 MB, and enabled `display_errors`. `add_product.php` ran `ffmpeg` through `shell_exec`.

**Fix:** Uploads require an admin. The server checks magic bytes for PNG, JPEG, WEBP, GIF, MP4, and WebM, rejects everything else (including PHP and SVG), and stores a random filename inside the upload directory. Images default to 8 MB and videos to 50 MB, both configurable. The media route only serves names recorded in the database and refuses paths that escape the upload directory. No shell is invoked.

### 11. Abuse controls and validation

The PHP app had no rate limit, no security headers, and no shared input schema. Database errors were sometimes returned to the browser.

**Fix:** Helmet, a strict CORS allowlist, global and auth rate limits, and Zod validation on inputs. The error handler does not return stack traces.

### 12. Debug copies and third-party ad code

The root contained duplicate storefronts (`indexbetter.php`, `try.php`, `sad.php`, and others) plus `pa_antiadblock_8857272.php`.

**Fix:** Those files live under `legacy/` and are not executed. The anti-adblock script was not ported.

### 13. Direct M-Pesa callbacks

`mpesa_payments` and `transactions` stored Daraja-style rows, including phone numbers, without a completed signature check in the app. The checkout customers actually used was Paystack with the `mobile_money` channel.

**Fix:** M-PESA is offered through Paystack and is verified with the same server-side checks as cards. The incomplete Daraja callback was not reimplemented.

### 14. Order enumeration

Orders used sequential ids, and several admin pages loaded an order by that id with no owner check.

**Fix:** Each order has a UUID `public_token` for the receipt link. Customers can list only their own orders. Admin order management is behind the admin role.

## Roles

| Role | Can do |
| --- | --- |
| customer | Register, manage profile, cart, wishlist, messages, and own orders |
| cashier | Open and close a till, sell, take returns, and read till reports |
| admin | Everything a customer can do, plus the till, products, orders, customers, media, inbox, contact messages, staff accounts, and activity |

Till prices are read from the database. A sale needs an open shift, and payments must equal the total. M-PESA codes are 10 characters. STK push uses Daraja when credentials are set. Outside production, `MPESA_MOCK` defaults to on and returns a mock code. Live eTIMS submission is not performed; receipts record `not_submitted` until KRA credentials are added.

Password reset tokens are random, stored only as SHA-256 hashes, expire after one hour, and can be used once. The forgot-password response is the same whether or not the email exists. Reset links are emailed when `SMTP_HOST` is set. In development, with no SMTP host, the link is written to the API log and is not returned to the browser.

## Production checklist

- Set long random `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` values.
- Set `COOKIE_SECURE=true` behind HTTPS.
- Set real Paystack keys and leave `PAYSTACK_MOCK` unset or `false`.
- Set `SEED_ADMIN_PASSWORD` before the first seed, then change it.
- Do not publish the `legacy/` directory.
- Set `SMTP_HOST`, `SMTP_FROM`, and `APP_URL` before relying on password-reset and order emails.
