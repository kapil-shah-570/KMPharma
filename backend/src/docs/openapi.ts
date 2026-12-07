/**
 * OpenAPI 3.1 description of the public contract. Every endpoint follows the same envelope:
 *   success → { success: true, data, meta? }   failure → { success: false, error: { code, message, details? } }
 * Money is always in NPR major units at the API boundary (stored internally as integer paisa).
 */
type Op = { tag: string; summary: string; auth?: "buyer" | "seller" | "admin" | "any" | "none"; stepUp?: boolean; idempotent?: boolean; body?: string; list?: boolean; perm?: string }
const E: Record<string, Op> = {}
const add = (method: string, path: string, op: Op) => { E[`${method} ${path}`] = op }

/* Auth */
add("post", "/auth/register", { tag: "Auth", summary: "Register a seller or buyer organization with its owner account", auth: "none", body: "Register" })
add("post", "/auth/login", { tag: "Auth", summary: "Sign in (portal from X-Client-App). May return an MFA challenge", auth: "none", body: "Login" })
add("post", "/auth/2fa/verify-login", { tag: "Auth", summary: "Complete an MFA login challenge", auth: "none" })
add("post", "/auth/refresh", { tag: "Auth", summary: "Rotate refresh token (httpOnly cookie, per portal) and issue access token", auth: "none" })
add("post", "/auth/logout", { tag: "Auth", summary: "Revoke current session", auth: "none" })
add("post", "/auth/step-up", { tag: "Auth", summary: "Exchange a TOTP code for a short-lived step-up token (X-Step-Up-Token)", auth: "any" })
add("get", "/auth/me", { tag: "Auth", summary: "Current user, role, permissions and organization", auth: "any" })
/* Marketplace */
add("get", "/marketplace/home", { tag: "Marketplace", summary: "Home content (prices only for eligible verified buyers)", auth: "none" })
add("get", "/marketplace/products", { tag: "Marketplace", summary: "Search products with facets", auth: "none" })
add("get", "/marketplace/products/{slug}", { tag: "Marketplace", summary: "Product detail with per-viewer price and eligibility", auth: "none" })
add("get", "/marketplace/suppliers/{slug}", { tag: "Marketplace", summary: "Verified supplier profile", auth: "none" })
/* Buyer */
add("get", "/buyer/cart", { tag: "Buyer · Cart & checkout", summary: "Server cart, re-priced and re-validated on every read", auth: "buyer" })
add("post", "/buyer/cart/items", { tag: "Buyer · Cart & checkout", summary: "Add item (price never accepted from client)", auth: "buyer", perm: "purchase:create" })
add("post", "/buyer/checkout", { tag: "Buyer · Cart & checkout", summary: "Create checkout session and reserve stock FEFO for CHECKOUT_RESERVATION_MINUTES", auth: "buyer", perm: "purchase:create" })
add("patch", "/buyer/checkout/{id}", { tag: "Buyer · Cart & checkout", summary: "Choose branch, address, shipping and notes", auth: "buyer" })
add("post", "/buyer/checkout/{id}/place", { tag: "Buyer · Cart & checkout", summary: "Place: authoritative re-price, PO + master order + per-supplier sub-orders in one transaction", auth: "buyer", idempotent: true, perm: "purchase:create" })
add("get", "/buyer/orders", { tag: "Buyer · Orders", summary: "Supplier sub-orders", auth: "buyer", list: true, perm: "orders:read" })
add("post", "/buyer/orders/{id}/cancel", { tag: "Buyer · Orders", summary: "Cancel (pending) or request cancellation (confirmed)", auth: "buyer", perm: "orders:manage" })
add("post", "/buyer/purchase-orders/{id}/approve", { tag: "Buyer · Purchase orders", summary: "Approve at current level (segregation of duties)", auth: "buyer", perm: "po:approve" })
add("post", "/buyer/goods-receipts", { tag: "Buyer · Purchase orders", summary: "Record receipt by batch; accepted stock added to branch inventory", auth: "buyer", perm: "grn:create" })
add("post", "/buyer/invoices/{id}/pay", { tag: "Buyer · Finance", summary: "Pay invoice via gateway (redirect) or submit offline proof", auth: "buyer", idempotent: true, perm: "finance:write" })
add("post", "/buyer/returns", { tag: "Buyer · After-sales", summary: "Request return/replacement within the return window", auth: "buyer", perm: "orders:manage" })
add("post", "/buyer/rfqs", { tag: "Buyer · RFQ", summary: "Create RFQ", auth: "buyer", perm: "rfq:manage" })
/* Payments */
add("get", "/payments/{provider}/start/{token}", { tag: "Payments", summary: "Browser hand-off to eSewa (signed form) or Khalti (initiate + redirect)", auth: "none" })
add("get", "/payments/return/esewa", { tag: "Payments", summary: "eSewa return: HMAC verified + server-side status check before marking paid", auth: "none" })
add("get", "/payments/return/khalti", { tag: "Payments", summary: "Khalti return: lookup API verified (status + amount) before marking paid", auth: "none" })
/* Company */
add("get", "/company/products", { tag: "Company · Catalog", summary: "Own products", auth: "seller", list: true, perm: "products:read" })
add("post", "/company/products", { tag: "Company · Catalog", summary: "Create product (draft or submit for approval)", auth: "seller", perm: "products:write" })
add("post", "/company/products/import", { tag: "Company · Catalog", summary: "Bulk import CSV/XLSX (async job)", auth: "seller", perm: "products:write" })
add("post", "/company/pricing/rules", { tag: "Company · Pricing", summary: "Create price rule (MRP-capped, non-overlapping tiers)", auth: "seller", perm: "pricing:write" })
add("post", "/company/pricing/rules/{id}/revise", { tag: "Company · Pricing", summary: "Version a rule (old closed, new linked)", auth: "seller", perm: "pricing:write" })
add("post", "/company/inventory/batches", { tag: "Company · Inventory", summary: "Receive stock into a batch", auth: "seller", perm: "inventory:write" })
add("post", "/company/inventory/adjustments", { tag: "Company · Inventory", summary: "Adjust batch (returns always enter quarantine)", auth: "seller", perm: "inventory:write" })
add("post", "/company/inventory/recalls", { tag: "Company · Inventory", summary: "Recall batches: block sale, release reservations, notify buyers", auth: "seller", perm: "inventory:write" })
add("post", "/company/orders/{id}/confirm", { tag: "Company · Orders", summary: "Confirm order", auth: "seller", perm: "orders:write" })
add("post", "/company/shipments", { tag: "Company · Logistics", summary: "Ship from allocations (consumes reserved stock); payment gate for online methods", auth: "seller", perm: "logistics:write" })
add("put", "/organization/payout-account", { tag: "Company · Organization", summary: "Change payout account (resets verification, holds settlements)", auth: "seller", stepUp: true, perm: "finance:write" })
/* Admin */
add("post", "/admin/companies/{id}/approve", { tag: "Admin · Verification", summary: "Verify company (requires verified required licenses)", auth: "admin", perm: "companies:verify" })
add("post", "/admin/companies/{id}/suspend", { tag: "Admin · Verification", summary: "Suspend: revokes sessions, suspends listings", auth: "admin", stepUp: true, perm: "companies:suspend" })
add("post", "/admin/licenses/{id}/verify", { tag: "Admin · Verification", summary: "Verify license with method + reference; recomputes eligibility", auth: "admin", perm: "documents:view" })
add("get", "/admin/documents/{fileId}/view", { tag: "Admin · Verification", summary: "Short-lived signed URL for a confidential document (audited)", auth: "admin", perm: "documents:view" })
add("patch", "/admin/buyers/{id}/eligibility", { tag: "Admin · Verification", summary: "Restrict eligibility (overrides can never widen)", auth: "admin", stepUp: true, perm: "buyers:limits" })
add("post", "/admin/products/{id}/approve", { tag: "Admin · Products", summary: "Approve product (Rx/controlled need verified registration)", auth: "admin", perm: "products:moderate" })
add("post", "/admin/finance/settlements/generate", { tag: "Admin · Finance", summary: "Build settlements from available unsettled ledger entries", auth: "admin", perm: "finance:manage" })
add("post", "/admin/finance/settlements/{id}/approve", { tag: "Admin · Finance", summary: "Approve (maker ≠ checker)", auth: "admin", stepUp: true, perm: "settlements:approve" })
add("post", "/admin/finance/settlements/{id}/record-transfer", { tag: "Admin · Finance", summary: "Record bank transfer for exact net payout", auth: "admin", stepUp: true, perm: "finance:manage" })
add("post", "/admin/commissions/rules/{id}/versions", { tag: "Admin · Finance", summary: "Version a commission rule", auth: "admin", stepUp: true, perm: "commissions:manage" })
add("post", "/admin/compliance/rules/{id}/versions", { tag: "Admin · Compliance", summary: "New regulatory rule version", auth: "admin", stepUp: true, perm: "compliance:rules" })
add("get", "/admin/audit/verify", { tag: "Admin · Audit", summary: "Verify the hash chain of the append-only audit log", auth: "admin", perm: "audit:read" })
add("patch", "/admin/settings/{section}", { tag: "Admin · Settings", summary: "Update a settings section", auth: "admin", stepUp: true, perm: "settings:manage" })

const paths: Record<string, Record<string, unknown>> = {}
for (const [k, op] of Object.entries(E)) {
  const [method, path] = k.split(" ")
  const params = [...path.matchAll(/{(\w+)}/g)].map((m) => ({ name: m[1], in: "path", required: true, schema: { type: "string" } }))
  const headers = [
    ...(op.auth && op.auth !== "none" ? [] : []),
    ...(op.stepUp ? [{ name: "X-Step-Up-Token", in: "header", required: true, schema: { type: "string" }, description: "From POST /auth/step-up" }] : []),
    ...(op.idempotent ? [{ name: "Idempotency-Key", in: "header", required: false, schema: { type: "string", pattern: "^[A-Za-z0-9_-]{8,100}$" }, description: "Replays the first response for 24h" }] : []),
    { name: "X-Client-App", in: "header", required: false, schema: { type: "string", enum: ["company-portal", "buyer-portal", "admin-portal"] } },
  ]
  paths[path] ??= {}
  paths[path][method] = {
    tags: [op.tag], summary: op.summary, description: [op.perm && `Requires permission \`${op.perm}\`.`, op.stepUp && "Requires step-up MFA.", op.idempotent && "Idempotent with Idempotency-Key."].filter(Boolean).join(" ") || undefined,
    parameters: [...params, ...headers, ...(op.list ? [{ name: "page", in: "query", schema: { type: "integer" } }, { name: "limit", in: "query", schema: { type: "integer", maximum: 100 } }, { name: "search", in: "query", schema: { type: "string" } }, { name: "sort", in: "query", schema: { type: "string" } }, { name: "from", in: "query", schema: { type: "string", format: "date" } }, { name: "to", in: "query", schema: { type: "string", format: "date" } }] : [])],
    security: op.auth === "none" ? [] : [{ bearer: [] }],
    ...(op.body ? { requestBody: { required: true, content: { "application/json": { schema: { $ref: `#/components/schemas/${op.body}` } } } } } : method !== "get" ? { requestBody: { content: { "application/json": { schema: { type: "object" } } } } } : {}),
    responses: { 200: { description: "OK", content: { "application/json": { schema: { $ref: "#/components/schemas/Success" } } } }, 401: { $ref: "#/components/responses/Error" }, 403: { $ref: "#/components/responses/Error" }, 404: { $ref: "#/components/responses/Error" }, 409: { $ref: "#/components/responses/Error" }, 422: { $ref: "#/components/responses/Error" }, 429: { $ref: "#/components/responses/Error" } },
  }
}

export const openApiDocument = {
  openapi: "3.1.0",
  info: { title: "KM Pharma Marketplace API", version: "1.0.0", description: "Central backend for the company dashboard, buyer marketplace and super admin dashboard. The backend is the single source of truth for permissions, prices, orders, stock, compliance and finance. Money values are NPR major units; all are recomputed server-side." },
  servers: [{ url: "/api/v1" }],
  tags: [...new Set(Object.values(E).map((o) => o.tag))].map((name) => ({ name })),
  paths,
  components: {
    securitySchemes: { bearer: { type: "http", scheme: "bearer", bearerFormat: "JWT", description: "Short-lived access token. Audience = portal. Refresh via httpOnly cookie kmp_{seller|buyer|admin}_rt." } },
    responses: { Error: { description: "Error", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } } },
    schemas: {
      Success: { type: "object", required: ["success", "data"], properties: { success: { const: true }, data: {}, meta: { $ref: "#/components/schemas/Meta" } } },
      Meta: { type: "object", properties: { page: { type: "integer" }, limit: { type: "integer" }, total: { type: "integer" }, totalPages: { type: "integer" } } },
      Error: { type: "object", properties: { success: { const: false }, error: { type: "object", required: ["code", "message"], properties: { code: { type: "string", enum: ["VALIDATION_ERROR", "UNAUTHORIZED", "FORBIDDEN", "NOT_FOUND", "CONFLICT", "RATE_LIMITED", "SESSION_EXPIRED", "STEP_UP_REQUIRED", "STEP_UP_INVALID", "MFA_ENROLMENT_REQUIRED", "ORG_SUSPENDED", "ORG_PENDING_APPROVAL", "ADMIN_SUSPENDED", "ACCOUNT_LOCKED", "INSUFFICIENT_STOCK", "PRICE_CHANGED", "NOT_ELIGIBLE", "INVALID_STATE", "IDEMPOTENCY_CONFLICT", "PAYMENT_FAILED", "INTERNAL_ERROR", "BAD_REQUEST", "MAINTENANCE"] }, message: { type: "string" }, details: { type: "array", items: { type: "object", properties: { field: { type: "string" }, message: { type: "string" } } } } } } } },
      Login: { type: "object", required: ["email", "password"], properties: { email: { type: "string", format: "email" }, password: { type: "string" }, rememberDevice: { type: "boolean" } } },
      Register: { type: "object", required: ["portal", "owner", "address", "acceptTerms"], properties: { portal: { enum: ["company", "buyer"] }, owner: { type: "object" }, company: { type: "object" }, organization: { type: "object" }, address: { type: "object" }, acceptTerms: { const: true } } },
    },
  },
}
