# Legacy Royals / BrandX PHP app

This directory is the original PHP storefront and admin, kept only as a reference for the rewrite. It is not mounted, built, or served by Docker or the new app.

Do not deploy it. It contains the SQL injection, missing authorization, forgeable cookies, and unsafe uploads described in `SECURITY.md`.

`BrandX.apk` and `royals.sql` were removed from the tree. The APK was a committed binary with a public download link. The SQL dump included customer emails, phone numbers, password hashes, remember tokens, and M-Pesa numbers. Both may still exist in older git history; purge that history separately if a full removal is required.
