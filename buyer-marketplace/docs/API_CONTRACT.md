# Buyer Marketplace ↔ Central API contract

This lists every endpoint the buyer marketplace calls. The envelope, list conventions (`page`, `limit`, `search`, `sort`, filters, `/export`), the auth model (in-memory access token plus an httpOnly `kmp_rt` refresh cookie) and the upload/notification endpoints are **the same as the company portal**. See `company-dashboard/docs/API_CONTRACT.md`. Payload types are in `src/types/domain.ts`.

Auth calls send `portal: "buyer"`. `POST /auth/register` takes `{ owner, organization: { legalName, type: BuyerType, registrationNumber, panVatNumber, email, phone, website? }, address, acceptTerms }`.

## Non-negotiable server rules

1. **Price visibility is decided per viewer.** Every public product response carries `price.visibility`:
   - `login_required` for guests,
   - `verification_required` for unverified organizations,
   - `not_eligible` when the buyer's license doesn't allow the product class,
   - `visible` otherwise.

   When the value isn't `visible`, **don't send any price fields at all** (`basePrice`, `eligiblePrice`, `tiers`, quote totals). Hiding them in the UI is not enough.
2. **Eligibility.** `organization.eligibility` is computed from buyer type plus verified licenses (Rx, controlled, narcotic, resale). Products the buyer can't buy return `purchasable: false` with a `purchaseRestriction` message. Cart, checkout, PO and RFQ endpoints reject them as well.
3. **All money is computed server-side.** That covers tiers, buyer-category and contract prices, promotions, tax, shipping, credit and totals. The client sends only product IDs and quantities.
4. **Stock is advisory until checkout.** `POST /buyer/checkout` re-prices the cart and **reserves stock** until `reservedUntil` (about 15 minutes). Run it in a Mongo transaction and release the reservation on expiry or cancel. `place` re-validates everything and fails with a 409 if anything changed.
5. **One checkout creates one PO with N supplier sub-orders.** Each sub-order is fulfilled, shipped and invoiced separately, and partial shipments are supported.
6. **Purchase approvals.** If an `ApprovalRule` matches (amount band, branch, product class, new supplier), the checkout or PO goes to `pending_approval`. Suppliers see nothing until the last approval level passes.
7. **Tenant scope.** Every `/buyer/*` query is scoped by the organization in the token, and by the user's `branchIds` when that list is set.
8. **Reviews.** One review per delivered order, from a member of the buying organization. Reviews go through moderation and rate limiting. Quality complaints go to disputes and compliance, never to reviews.

## Public marketplace (`/marketplace`), with optional auth
| Method | Path | Notes |
|---|---|---|
| GET | /home | `HomeContent` |
| GET | /categories | `Category[]` |
| GET | /products | search: `q`, `field` (all/name/generic/brand/manufacturer/category), `category`, `manufacturer`, `supplier`, `dosageForm`, `strength`, `packageSize`, `province`, `availability`, `delivery`, `inStock`, `offers`, `registered`, `verifiedOnly`, `priceMin`/`priceMax` (verified buyers only), `moqMax`, `purchasable`, `sort`. Multi-value filters are comma-separated. Returns `{ items, meta, facets: SearchFacets }` |
| GET | /suggest?q&field | `{ products, generics, brands, manufacturers, categories }` |
| GET | /products/:slug | `MarketplaceProduct` |
| GET | /products/by-id/:id | `MarketplaceProduct` (used to prefill RFQs) |
| GET | /products/:slug/equivalents | same `equivalenceKey`, verified suppliers only |
| POST | /compare `{productIds, quantity}` | `{ comparable, reason?, rows: [{product, quote?}] }`. Reject the request if the `equivalenceKey`s differ |
| GET | /suppliers, /suppliers/:slug | `Supplier` |

## Buyer (`/buyer`), auth required
| Area | Endpoints |
|---|---|
| Pricing | `POST /pricing/quote {productId, variantId?, quantity}` → `PriceQuote` |
| Favourites | `POST /favourites/products {id}` · `DELETE /favourites/products/:id` · same for `/favourites/suppliers` |
| Cart | `GET /cart` · `POST /cart/items {productId,variantId?,quantity}` · `POST /cart/items/bulk {items}` → Cart + `skipped[]` · `PATCH /cart/items/:id {quantity}` · `DELETE /cart/items/:id` · `DELETE /cart`. Every call returns the full re-validated `Cart` |
| Checkout | `POST /checkout {branchId?}` → `CheckoutSession` · `GET/PATCH /checkout/:id {branchId,addressId,shipping[],notes[]}` · `POST /checkout/:id/place {paymentMethod, provider?, useCreditFor[], poReference?, acceptTerms}` → `CheckoutResult` (with `payment.redirectUrl` for gateways; https only) · `POST /checkout/:id/cancel` · `GET /checkout/:id/result` |
| Orders | CRUD-list `/orders` (+`/export`, `GET :id/pdf`) · actions `cancel {reason}`, `confirm-delivery {shipmentId}` |
| Returns / disputes | `/returns` (create `{orderId,type,items,attachmentIds,notes}`) · `/disputes` (create; actions `messages {message}`, `escalate`, `accept-resolution`) |
| Purchase orders | `/purchase-orders` CRUD (`PATCH` on a non-draft PO = amendment → new version, needs `amendmentReason`) · `POST /purchase-orders/from-cart` · actions `submit`, `approve {comment}`, `reject {comment}`, `place`, `cancel {reason}`, `close` · `GET :id/pdf` · list filter `pendingWithMe=true` |
| Goods receipts | `/goods-receipts` (create `{orderId, shipmentId?, items[{orderItemId, receivedQty, acceptedQty, rejectedQty, batchNumber, expiresAt, rejectionReason?}], addToInventory, notes}`). Updates order `receivedQty`, PO status, invoice matching and inventory |
| RFQs | `/rfqs` CRUD (create `{…, supplierIds, openToAllVerified, publish}`) · actions `publish`, `cancel` · `GET :id/quotations` · `GET/POST :id/negotiation?supplierId` · `POST :id/quotations/:qid/counter {items[{rfqItemId,unitPrice}], message}` · `…/accept` → `{purchaseOrder}` · `…/reject {reason}` |
| Inventory | `/inventory/items` CRUD (filters `branchId`, `status`, `source`) · `GET /inventory/items/:id/purchase-history` · `POST /inventory/adjustments {itemId,type,quantity,reason,toBranchId?}` · `/inventory/movements` · `GET /inventory/summary?branchId` |
| Reorder | `/reorder/suggestions` (list) · action `dismiss`. **Never creates orders.** |
| Finance | `/invoices` (+`:id/pdf`, `POST :id/pay {method,provider?,reference?,proofFileId?,amount}` → `{redirectUrl?}`) · `/payments` · `/credit-notes` · `/refunds` · `/credit-accounts` (create = credit request) · `GET /finance/summary` · `GET /finance/reports/:kind?from&to&format` |
| Suppliers | `/suppliers` (my suppliers, `relation` filter) · `GET /suppliers/:id/history` · `POST/DELETE /suppliers/:id/preferred` |
| Reviews | `/reviews` (create `{orderId, ratings, comment}`) · action `flag-response {reason}` |
| Organization | `GET/PATCH /organization` · `POST /organization/submit-verification` · CRUD `/organization/licenses`, `/branches`, `/addresses` (`branchId` filter), `/approval-rules`, `/employees` (`branchIds`, filter `permission`; actions `disable`, `enable`, `resend-invite`) |
| Messaging | `/conversations` (create `{type: supplier\|order\|rfq, participantId, referenceId?, subject?}`) · `:id/messages` · `:id/read` |
| Analytics & reports | `GET /analytics/overview?from&to&branchId` → `BuyerOverview` · `GET /reports/:key` → `ReportResult` (see `src/features/reports/api.ts`) · `GET /reports/:key/export` |
| Support | `/support/tickets` (+ `:id/messages`) |

## Socket.IO events used
`notification:new`, `order:updated`, `rfq:updated` (new quotation or counteroffer), `chat:message`, `chat:typing`. The buyer joins the `org:<id>` room.
