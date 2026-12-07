# Super Admin ↔ Central API contract

This lists every endpoint the admin console calls. The envelope, list conventions (`page`, `limit`, `search`, `sort`, filters, `GET …/export?format=csv|xlsx`), uploads and notifications are the same as in `company-dashboard/docs/API_CONTRACT.md`. Payload types are in `src/types/domain.ts`.

## Security model (backend must enforce)

| Concern | Requirement |
|---|---|
| Separate session | Refresh cookie `kmp_admin_rt` (httpOnly, Secure, SameSite=Strict, `Domain=admin.yourdomain.com`). Admin tokens must never be accepted by seller or buyer endpoints, and seller or buyer tokens never by `/admin/*`. |
| MFA mandatory | `POST /auth/login` (portal `admin`) **never** returns a session. It returns `{twoFactorRequired, challengeId}` or `{enrolmentRequired, enrolmentToken}`. The 2FA policy cannot be switched off. |
| Step-up MFA | Sensitive endpoints require header `X-Step-Up-Token`. Without a valid token, respond `403 {error:{code:"STEP_UP_REQUIRED"}}`; the client then prompts for a code and retries once. `POST /auth/step-up {code, action?}` → `{stepUpToken, expiresAt}` (about 5 minutes, bound to the admin and session). An invalid or expired token returns `STEP_UP_INVALID`. **Apply this to:** org approve/reject/suspend/reactivate, license verify/reject, buyer eligibility and limits, product suspend/restrict, regulatory rule versions, order interventions, dispute resolution, refunds, settlement approve and transfer, adjustments, commission rules, admin invite/role/suspend/reset-mfa, settings, recalls, gateway credentials. |
| Session expiry | Return `401 SESSION_EXPIRED` when the absolute lifetime ends. The UI also signs out after `NEXT_PUBLIC_IDLE_TIMEOUT_MINUTES` of inactivity. |
| Suspended admin | Return `403 ADMIN_SUSPENDED` and revoke the admin's refresh tokens. |
| RBAC | Every route checks the permission strings in `src/lib/permissions.ts`. `super_admin` implies all of them. Hiding things in the UI is not authorization. |
| Maker-checker | Settlements and adjustments cannot be approved by the admin who created or prepared them. |
| Immutable money | Completed payments, settlements and ledger entries are never updated. All corrections are `Adjustment` records that post new ledger entries after approval. |
| Audit log | Every mutating admin call writes an `AuditEntry` (actor, action, entity, reason, field-level changes, IP, `stepUp`) to an **append-only** collection. Each entry stores `hash = sha256(prevHash + canonical(entry))`. `GET /admin/audit/verify` recomputes the chain. Deny update and delete on this collection at the database-role level. |
| Documents | `GET /admin/documents/:fileId/view` → `{url, expiresAt, watermark}`, a signed URL valid for 5 minutes or less, only for admins with `documents:view`. Log each view. Never return raw storage URLs in entity payloads. |
| License validity | A license becomes `verified` only through `POST /admin/licenses/:id/verify {method, reference, confirmedExpiry?, notes?}`. Eligibility is derived only from verified licenses plus the active `eligibility_matrix` and `required_license` rules. |
| Promotions | Placements, coupons and seller promotions must be rejected for restricted, controlled or narcotic, unregistered or unverified-seller products. Placements are auto-blocked if the target later becomes ineligible. |

## Endpoints

### Auth (`/auth`, portal `admin`)
`POST /login` · `POST /2fa/verify-login` · `POST /2fa/enrol/start {enrolmentToken}` → `{qrCodeDataUrl, secret}` · `POST /2fa/enrol/complete {enrolmentToken, code}` → session + `recoveryCodes` · `POST /2fa/recovery-codes` · `GET /me` → `{user}` · `POST /step-up` · `POST /logout`, `/logout-all` · `POST /forgot-password`, `/reset-password`, `/change-password` · `GET /sessions`, `DELETE /sessions/:id` · `GET /login-history` · `POST /accept-invite {token, name, password}` → `{enrolmentToken}`

### Admin (`/admin`)
| Area | Endpoints |
|---|---|
| Search | `GET /search?q` → `{companies, buyers, products, orders}`, filtered by the caller's permissions |
| Dashboard | `GET /analytics/overview?from&to` → `GlobalOverview` (`src/features/admin/dashboard.ts`) |
| Companies | `/companies` list/detail · actions `approve {notes}`, `reject {reason}`, `request-documents {documents[], message}`, `suspend {reason}`, `reactivate {reason}` · `GET :id/employees`, `GET :id/performance` · `POST :id/risk-flags`, `POST :id/risk-flags/:flagId/resolve` |
| Buyers | `/buyers` same actions · `PUT :id/eligibility {overrides, reason}` (overrides may only **restrict**) · `PUT :id/limits {limits, reason}` · `POST :id/branches/:branchId/{approve,suspend,reactivate}` · employees and risk flags as above |
| Licenses | `/licenses` (filters `orgType`, `status`, `type`, `expiringWithin`) · `verify`, `reject` |
| Documents | `GET /documents/:fileId/view` |
| Products | `/products` (filters `status`, `registration`, `prescriptionClass`, `restricted`, `categoryId`, `companyId`, `promotable`) · actions `approve`, `reject`, `suspend`, `reinstate`, `restrict {reason, allowedBuyerTypes}`, `unrestrict`, `verify-registration {method, reference, expiresAt}`, `invalidate-registration`, `link-master {genericId, brandId, categoryId}` · `POST :id/variants/:vid/{suspend,reinstate}` · `POST :id/images/:imageId/review {decision, reason}` · `GET :id/history`, `GET :id/duplicates` · `/products/duplicate-clusters` with `dismiss`, `resolve {keepProductId}` |
| Catalogue | CRUD `/catalog/categories` (`parentId`, `kind`, `position`) · CRUD `/catalog/{generics,brands,dosage-forms,strength-units,attributes}` |
| Compliance | `GET /compliance/summary` · `/compliance/suspicious` with `assign-to-me`, `clear`, `escalate`, `report` · `/compliance/rules` list · `POST /compliance/rules/:id/versions {config, effectiveFrom, reason, active}` · `GET /compliance/rules/:id/versions` · `/compliance/notices` (create, list) · `GET /organizations?search` (companies and buyers, for targeting notices) |
| Orders | `/orders` (filters incl. `sellerId`, `buyerId`, `cancellation`, `onHold`, `controlled`) · actions `hold`, `release`, `cancel-sub-order {subOrderId, reason, refund}`, `cancellation-decision {subOrderId, decision, reason}`, `notes {note}` |
| Returns | `/returns` · actions `escalate`, `quality-report` |
| Disputes | `/disputes` · actions `messages {to, message, attachmentIds}`, `notes {note}`, `assign-to-me`, `escalate`, `request-info {party, message}`, `resolve {decision, refundAmount?, summary}` |
| Finance | `/finance/transactions` · `/finance/refunds` (`approve`, `reject`, `retry`) · `/finance/balances` (`hold`, `release`) · `/finance/settlements` (`POST /generate {periodStart, periodEnd}`, `submit`, `approve`, `reject`, `hold`, `record-transfer {bank, reference, amount, transferredAt, proofFileId}`, `GET :id/statement`) · `/finance/adjustments` (create, `approve`, `reject`) · `/finance/reconciliation` (create `{gateway, periodStart, periodEnd, statementFileId}`, `GET :id/items?status`, `POST :id/items/:itemId/resolve {resolution, createAdjustment}`) · `GET /finance/invoices` (adjustment targets) |
| Commissions | `/commissions/rules` (create; `POST :id/versions` creates a new immutable version) · `/commissions/ledger` · `POST /commissions/preview {sellerId?, categoryId?, amount}` → `{rule, commission, transactionFee, net, explanation[]}` |
| Subscriptions | `/subscriptions/plans` CRUD (an update creates a new plan version) · `/subscriptions` (`change-plan {planId, effective, reason}`, `renew`, `cancel`) · `/subscriptions/invoices` (+ `:id/pdf`) |
| Promotions | `/promotions/seller` (`approve`, `reject`, `pause`) · `/promotions/placements` (create, `end`) · `/promotions/banners` (create, `end`) · `/promotions/coupons` (create, `disable`) |
| Logistics | `/logistics/shipments` · `/logistics/excursions` (`investigate`, `quarantine`, `close`) · `/logistics/partners` CRUD · `/logistics/warehouses` (`verify-cold-chain`, `suspend`) · `GET /logistics/performance?from&to` |
| Recalls | `/recalls` (create = platform recall) · `PATCH :id {quarantineInstructions}` · `GET :id/buyers?status` · `POST :id/notify {buyerIds, channels}` · `POST :id/regulatory-reports` · `POST :id/close {summary}` |
| Support & comms | `/support/tickets` (`messages {text, internal, attachmentIds, status?}`, `assign-to-me`, `status`, `priority`) · `/communications/announcements` (create, `send`, `cancel`) · `/communications/templates` (`PATCH` creates a new version, `test {to}`) |
| Reports | `GET /reports/:key?from&to` → `ReportResult` · `GET /reports/:key/export?format=csv\|xlsx\|pdf` |
| Admins | `/admins` (invite `{name, email, roleId}`; actions `role {roleId}`, `suspend`, `reactivate`, `reset-mfa`, `resend-invite`, `revoke-sessions`) · `/admins/roles` CRUD · `/admins/login-events` (filters `userId`, `success`) |
| Audit | `/audit` (filters `actorId`, `actorType`, `entityType`, `stepUp`, dates) · `GET /audit/entity?type&id` · `GET /audit/verify` |
| Settings | `GET /settings` → `PlatformSettings` · `PUT /settings/:section` (body + `reason`) · `PUT /settings/api/gateways/:id/credentials` (write-only) |

## Socket.IO
Admin sockets join `admins` and permission-scoped rooms. Events: `notification:new`, `order:new`, `order:updated`, `admin:verification_queued`, `admin:verification_updated`, `admin:compliance_alert`, `admin:ticket_updated`.
