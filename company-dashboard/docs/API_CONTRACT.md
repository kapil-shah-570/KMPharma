# Company Portal ↔ Central API contract

This frontend calls only the endpoints below. The Express.js backend (project 4) must implement them.
Base URL: `NEXT_PUBLIC_API_URL` (e.g. `https://api.yourdomain.com/api/v1`).

## Conventions

**Envelope**

```jsonc
// success
{ "success": true, "data": <T>, "meta": { "page": 1, "limit": 20, "total": 248, "totalPages": 13 } }
// error
{ "success": false, "error": { "code": "VALIDATION_ERROR", "message": "…", "details": [{ "field": "sku", "message": "Already exists" }] } }
```

`details[].field` uses dotted paths (`address.city`, `items.0.unitPrice`). The UI attaches them to the matching form fields.

**Lists** accept `page`, `limit`, `search`, `sort` (`field` or `-field`), and any filter shown in the UI (`status`, `type`, `warehouseId`, `from`, `to`, …). Filtering, sorting and pagination happen server-side. Every list has `GET <collection>/export?format=csv|xlsx` (same filters), which returns a file with `Content-Disposition`.

**Auth**
- Access token: short-lived JWT in the response body, sent as `Authorization: Bearer`. The frontend keeps it in memory only.
- Refresh token: `httpOnly; Secure; SameSite=Lax` cookie named `kmp_rt` (configurable), with `Domain=.yourdomain.com` so the portal's middleware can see that it exists.
- CORS: `credentials: true` with an explicit origin allow-list.
- `401` means the access token expired. The client calls `POST /auth/refresh` once and retries.
- `403` with `error.code = ORG_SUSPENDED | ORG_PENDING_APPROVAL` redirects the user to the matching status screen.

**Tenant isolation (critical).** Every `/company/*` and `/organization/*` handler must scope its queries by the `organizationId` from the token, never by a value from the request. Permissions (`products:write`, …; see `src/lib/permissions.ts`) are enforced server-side. The UI only hides controls.

**Money.** Numbers in major units with 2-decimal precision, computed server-side. Order lines store a price snapshot that never changes afterwards.

**Actions.** `POST <collection>/:id/<action>` with a JSON body, returning the updated resource.

## Endpoints

### Auth (`/auth`)
| Method | Path | Body → Result |
|---|---|---|
| POST | /login | `{email,password,rememberDevice,portal:"company"}` → session `{accessToken,user,organization}` or `{twoFactorRequired,challengeId,method}` |
| POST | /2fa/verify-login | `{challengeId,code,recovery?}` → session |
| POST | /register | `{owner,company,address,acceptTerms,portal}` → session (org `pending`) |
| POST | /refresh | cookie → `{accessToken}` (rotate refresh token) |
| GET | /me | → `{user,organization}` |
| POST | /logout, /logout-all | |
| POST | /forgot-password `{email}` · /reset-password `{token,password}` | |
| POST | /verify-email `{token}` · /verify-email/resend · /verify-phone/send · /verify-phone `{code}` | |
| POST | /2fa/setup → `{qrCodeDataUrl,secret}` · /2fa/enable `{code}` → `{recoveryCodes}` · /2fa/disable `{code,password}` | |
| POST | /change-password `{currentPassword,newPassword}` | |
| GET / DELETE | /sessions, /sessions/:id | |
| POST | /accept-invite `{token,name,password,phone?}` → session | |

### Me, uploads, notifications, catalog
- `PATCH /me` `{name,phone,avatarFileId?}` → User
- `GET|PUT /me/notification-preferences` → `{channels:{[event]:{inApp,email,sms}}}`
- `POST /uploads` (multipart `files[]`, `purpose`) → `FileRef[]`. Validate MIME type and size, scan files, store in Cloudinary/S3, scope by org.
- `GET /notifications` (list) · `GET /notifications/unread-count` → `{count}` · `POST /notifications/:id/read` · `POST /notifications/read-all`
- `GET /catalog/categories` → `Category[]`

### Organization (`/organization`)
`GET|PATCH /` · `POST /logo {fileId}` · `POST /submit-verification` · CRUD `/licenses`, `/branches`, `/api-keys` (create returns `secret` once), `/webhooks` · `GET|PUT /payout-account` (response masks the account number)

### Company resources (`/company`)
All of the following are CRUD collections (`GET list`, `GET /:id`, `POST`, `PATCH /:id`, `DELETE /:id`, `GET /export`), plus the listed actions.

| Collection | Actions / extra routes |
|---|---|
| /products | `bulk {ids,action:submit_for_approval\|set_status\|set_availability,value}` · `:id/submit-for-approval` · `POST /import {fileId,mode,submitForApproval}` → ImportJob · `GET /import/:jobId` · `GET /import/template` |
| /pricing/rules | `:id/revise` (closes the current version, creates a new one; never mutates history) · `:id/deactivate` |
| /pricing/history | read-only |
| /promotions | `:id/pause` · `:id/resume` · `POST /preview {customerId?,buyerCategory?,promotionId?,draft?,lines}` → DiscountPreview (enforces regulated caps; `warnings[]`) |
| /warehouses | |
| /inventory/batches | `POST` = goods receipt · `:id/trace` → `{orders[]}` |
| /inventory/movements | read-only ledger |
| `POST /inventory/adjustments` | `{batchId,type,quantity,reason}` |
| /inventory/transfers | `dispatch` · `receive` · `cancel {reason}` |
| /inventory/alerts | read-only |
| /inventory/recalls | `complete {notes}` |
| `GET /inventory/summary` | `?warehouseId` |
| /orders | `confirm` · `reject {reason}` · `allocate {strategy:"fefo"}` · `status {status}` · `cancellation {decision,reason}` · `invoice` · `PUT :id/allocations` |
| /returns | `approve` · `reject` · `receive {restock,notes}` · `refund` · `replace` |
| /disputes | `respond {message,proposedResolution?}` |
| /rfqs | `GET|POST :id/quotations` · `GET|POST :id/negotiation` · `decline {reason}` · `withdraw-quotation` · `accept-po` → Order |
| /customers | `credit-terms {creditLimit,creditDays,status,notes}` |
| /contracts | `send` · `terminate {reason}` · `renew` · `GET :id/fulfilment` |
| /invoices | `GET :id/pdf` · `POST :id/remind` |
| /payments, /credit-notes (`:id/pdf`), /refunds (`approve`, `reject`), /settlements (`GET :id` with `lines[]`) | |
| /shipments | `status {status,location,note,proofOfDelivery?}` · `temperature-logs {tempC,recordedAt}` |
| /delivery-partners | |
| /employees | `disable` · `enable` · `resend-invite` |
| /conversations | `GET|POST :id/messages` (`before` cursor) · `POST :id/read` |
| /support/tickets | `POST :id/messages` |

Analytics and reports:
- `GET /company/analytics/overview?from&to` (shape: `DashboardOverview` in `src/features/analytics/api.ts`)
- `GET /company/finance/summary`
- `GET /company/finance/tax-summary`
- `GET /company/finance/reports/:kind?from&to&format` (kind: `tax|statement|pnl|receivables`)
- `GET /company/reports/:key?from&to` → `ReportResult` (see `src/features/reports/api.ts`), and `GET /company/reports/:key/export`
- `GET /company/search?q&limit` → `{products,orders,customers,rfqs}`

## Inventory invariants the backend must guarantee
- `available = quantity − reserved − quarantined − damaged`, and it is **0** when the batch status is `recalled`, `expired` or `quarantined`.
- Allocation and reservation use FEFO across sellable batches only, inside a MongoDB transaction with optimistic concurrency (version field) to prevent overselling.
- Returned stock enters quarantine. It becomes sellable only after `release_quarantine`.
- Every stock change writes an immutable `StockMovement`.

## Socket.IO
Connect to `NEXT_PUBLIC_SOCKET_URL` with `auth.token = accessToken`. Reject with `UNAUTHORIZED` on an expired token. The server places each socket in an `org:<id>` room.

| Server → client | Client → server |
|---|---|
| `notification:new` (AppNotification), `order:new`, `order:updated`, `rfq:new`, `rfq:updated`, `inventory:alert`, `chat:message` (ChatMessage), `chat:typing {conversationId,userId,name}` | `chat:join {conversationId}`, `chat:leave`, `chat:typing {conversationId}` |

Type definitions for every payload are in `src/types/domain.ts`.
