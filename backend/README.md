# KM Pharma — Central Backend API

One backend for the **company dashboard** (sellers), the **buyer marketplace and dashboard**, and the **super admin dashboard**. It is the single source of truth for permissions, prices, stock, orders, compliance and finance. The frontends never decide those.

Stack: Node 22, Express 5, TypeScript, MongoDB 7 (replica set, multi-document transactions), Mongoose 8, Redis, BullMQ, Zod, JWT + rotating refresh cookies, TOTP MFA, Socket.IO, S3-compatible storage, Pino, Vitest + Supertest, Docker.

## Quick start

```bash
cp .env.example .env            # fill the secrets (see comments in the file)
docker compose up -d mongo redis minio minio-init mailpit
npm install
SEED_ADMIN_EMAIL=you@company.np SEED_ADMIN_PASSWORD='a-long-passphrase' npm run seed
npm run dev                     # API on :4000, docs at http://localhost:4000/docs
npm run worker                  # background jobs + schedules (separate terminal)
npm test                        # 39 tests on an in-memory replica set (no external services)
```

Mailpit UI: http://localhost:8025 · MinIO console: http://localhost:9001.

The super admin enrols TOTP MFA at first login. Admin access without MFA is refused.

## Layout

```
src/
  app.ts, server.ts            HTTP app (helmet, CORS allowlist, rate limits, maintenance mode) and boot
  config/env.ts                Zod-validated environment
  lib/                         errors, money (integer paisa), crypto, query builder, CRUD helper, exports
  middleware/                  authenticate(portal), requirePermission, requireStepUp, idempotency, sanitize, errors
  modules/
    auth/                      login, MFA, step-up, sessions (per-portal refresh cookies), invites
    identity/                  organizations, members, roles, licenses, team management
    catalog/                   products (versioned changes, moderation states, CSV/XLSX import)
    pricing/                   engine (pure), eligibility, quote service, rules & promotions routes
    inventory/                 batches, FEFO reservations, transfers, alerts, traceability, recalls
    orders/                    cart, checkout, purchase orders, seller orders, shipments
    finance/                   payments (eSewa/Khalti), commission, immutable ledger, settlements, adjustments
    commerce/                  returns, disputes, reviews, RFQs, contracts, GRN, buyer stock, recalls, plans
    support/, reports/, documents/ (PDF), notifications/, audit/ (hash-chained), compliance/ (versioned rules)
  routes/                      buyer, company (+ /organization), admin, marketplace, common
  jobs/                        queues, worker, scheduled tasks
tests/                         pricing, auth/isolation, commerce flows, route smoke test
```

## API conventions

- Base path `/api/v1`. Success `{ success: true, data, meta? }`. Failure `{ success: false, error: { code, message, details? } }`.
- Lists accept `page`, `limit` (≤100), `search`, `sort` (`-field` for descending), `from`/`to`, and whitelisted filters. A client filter can narrow the tenant scope but never override it.
- **Money is NPR major units** at the boundary and integer paisa in storage.
- Headers: `Authorization: Bearer <access>`, `X-Client-App: company-portal | buyer-portal | admin-portal`, `X-Step-Up-Token` for sensitive actions, and `Idempotency-Key` for checkout, payment and refund POSTs.
- OpenAPI: `GET /docs` (UI) and `GET /docs.json` (not exposed in production).

## Security model

| Concern | Implementation |
|---|---|
| Sessions | 15-minute access JWT (audience = portal). Refresh token is `sessionId.secret`, stored as a SHA-256 hash in an httpOnly cookie per portal (`kmp_seller_rt`, `kmp_buyer_rt`, `kmp_admin_rt`) and rotated on every use. Replaying a rotated token revokes the session. |
| Authorization | Permissions are loaded from the database on each request (60-second Redis cache, invalidated on change). They are never trusted from the token. Owners hold every permission in their portal. Nobody can grant a permission they don't hold. |
| MFA | TOTP with AES-256-GCM-encrypted secrets, anti-replay, and hashed recovery codes. Mandatory for admins. Step-up tokens are bound to the session and required for suspensions, settings, commission and compliance rule changes, settlement approval and transfers, API keys, payout account changes and admin management. |
| Tenancy | Every seller and buyer query is scoped to `ctx.orgId` server-side. Sellers can be limited to warehouses and buyers to branches. |
| Injection | Request bodies are Zod-validated. Keys starting with `$` or containing `.` are rejected in body and query. Search uses escaped regexes. |
| Files | File types are checked by magic bytes. Licenses, contracts, proof of delivery and imports are private, served only through short-lived signed URLs to the owner, organizations they were shared with, or admins with `documents:view` (every admin view is audited). |
| Audit | The audit log is append-only and hash-chained with a compare-and-swap chain head. `GET /admin/audit/verify` recomputes the chain. |

## Business rules enforced here

- **Prices** come only from the engine. Precedence: contract → negotiated → buyer category → quantity tier → standard. Prices are capped at MRP, at most one promotion applies per line, and no promotions apply to contract prices or to controlled or narcotic products. The platform `maxDiscountPct` caps discounts. Bulk offers are distributed pro-rata. Prices are re-quoted when the order is placed, and each order line keeps an immutable price snapshot.
- **Eligibility** requires a verified buyer, license-derived class flags (admin overrides can only restrict), the regulatory matrix, product restrictions, and a verified seller. Anonymous and unverified viewers never see wholesale prices or exact stock.
- **Stock** is reserved FEFO with atomic conditional updates inside transactions, so it can't be oversold under concurrency (tested). Reservations are all-or-nothing per line, held for `CHECKOUT_RESERVATION_MINUTES` at checkout and `APPROVAL_RESERVATION_HOURS` while awaiting buyer approval, and swept by the worker. A minimum remaining shelf life applies.
- **Returned goods** always enter quarantine. Failed inspections are moved to damaged. Releasing stock from quarantine is a separate audited action, and expired stock can never be released.
- **Recalls** block the affected batches, release unshipped reservations on those batches only, flag the same batches in buyer inventories, and notify buyers and admins.
- **Payments**: an order is never marked paid because of a redirect. eSewa callbacks need a valid HMAC signature and a server-side status check against the stored amount. Khalti payments are verified through the lookup API (status and exact amount). Duplicate callbacks are deduplicated. Online-payment orders cannot ship until verified, and unpaid orders are cancelled after 60 minutes (with a final gateway re-check).
- **Trade credit** is extended by sellers to buyers, with atomic limit checks. The platform does **not** lend money or hold customer funds. Payouts are recorded bank transfers against approved settlements.
- **Finance**: the ledger is immutable. Delivery books the sale (plus shipping), commission and fees, with funds available after the payout hold. Settlements and adjustments are maker-checker, and the approver can never be the preparer. Changing the payout account resets its verification and holds pending settlements.

## Google sign-in

Available on the **buyer** and **company** portals (not admin). The button appears automatically once configured.

1. Google Cloud Console → APIs & Services → **OAuth consent screen**: set it up (External), add scopes `openid`, `email`, `profile`.
2. **Credentials → Create credentials → OAuth client ID → Web application**.
   - Authorized redirect URI: `http://localhost:4000/api/v1/auth/google/callback` (production: `https://api.<your-domain>/api/v1/auth/google/callback`).
3. Put the values in `backend/.env`: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` (must match step 2 exactly), then restart the API.

The flow is server-side authorization code with PKCE and nonce. The ID token is verified against Google's keys (issuer, audience, expiry, nonce, `email_verified`), and `state` is single-use and bound to an httpOnly browser cookie. Existing accounts link by verified email. If the existing account's email was never verified, its password is wiped and its sessions revoked (pre-registration takeover defence). MFA still applies. New users finish organization registration and license verification as usual.

## Security testing

`tests/security.test.ts` covers the issues found in the live attack pass: `javascript:`/`data:` URL XSS, SSRF via encoded loopback and metadata addresses, lockout DoS, spoofed `X-Forwarded-For`, and the Google OAuth threats (login CSRF, state replay, token reuse, email mismatch, pre-registration takeover, MFA bypass, open redirect). Set `TRUST_PROXY` to the real number of proxies in front of the API in production (0 when none).

## Background jobs (worker)

Every 2 minutes: reservation and approval-hold sweeps. Every 10 minutes: unpaid-order cancellation. Every 5 minutes: payment re-verification. Hourly: low-stock alerts. Every 15 minutes: promotion and RFQ expiry. Daily: license expiry (warnings, then eligibility recompute and suspension), batch expiry, auto-completion after the return window, and overdue invoices. Weekly: settlement generation. Failed jobs retry with backoff, then move to the `dead-letter` queue. In tests, jobs run inline.

## Frontend integration

| App | Env |
|---|---|
| company-dashboard | `NEXT_PUBLIC_API_URL=http://localhost:4000/api/v1`, `NEXT_PUBLIC_REFRESH_COOKIE_NAME=kmp_seller_rt` |
| buyer-marketplace | `NEXT_PUBLIC_API_URL=http://localhost:4000/api/v1`, `NEXT_PUBLIC_REFRESH_COOKIE_NAME=kmp_buyer_rt` |
| admin-dashboard | `NEXT_PUBLIC_API_URL=http://localhost:4000/api/v1`, `NEXT_PUBLIC_REFRESH_COOKIE_NAME=kmp_admin_rt` |

Each app sends `X-Client-App` on every request, including the refresh call.

## Production notes

- Run MongoDB as a real replica set and restrict the app's database role so it can't update or delete `auditlogs` and `ledgerentries`.
- Put the API behind TLS and set `COOKIE_DOMAIN` to the shared parent domain. Keep `TRUST_PROXY` accurate for rate limiting.
- Store secrets in a secret manager. Rotate `JWT_*` (this invalidates sessions) and gateway credentials (set via `PUT /admin/settings/api/gateways/:id/credentials`, encrypted at rest).
- Scale the API horizontally (stateless; Socket.IO needs sticky sessions or the Redis adapter) and run one or more workers. Schedulers deduplicate with Redis locks.

## Performance

- **Caching (Redis):** auth principals (60 s), platform settings (30 s), regulatory rules (60 s), and anonymous public catalogue reads (`/marketplace/*`, `/catalog/categories`, 60–300 s, `X-Cache: HIT|MISS`). Signed-in buyers always get live data. Any successful write to products, pricing, promotions, seller profile, settings, rules or admin actions bumps a catalogue version, so cached pages go stale immediately.
- **Queues (BullMQ):** email, SMS, notification delivery, product imports (`imports` queue), scheduled maintenance and finance jobs. Run `npm run worker` next to the API.
- **Compression:** API responses over 1 KB are Brotli- or gzip-compressed (built-in zlib). Next.js compresses HTML with gzip; let your CDN or reverse proxy add Brotli for static assets (nginx `brotli on;`, Cloudflare/CloudFront do it automatically).
- **Indexes:** production runs with `autoIndex` off. After each deploy run `npm run db:indexes` (adds missing indexes only, never drops).
- **Static files / CDN:** point `S3_PUBLIC_BASE_URL` at your CDN for uploaded images; set `CDN_URL` in the portals for Next.js assets.
