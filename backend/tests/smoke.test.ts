import { describe, expect, it } from "vitest"
import { api, makeBatch, makeBuyer, makeProduct, makeSeller, makeUser } from "./factories.js"
import { signStepUp } from "../src/modules/auth/tokens.js"

const P = "/api/v1"
const SELLER = ["/company/products", "/company/pricing/rules", "/company/pricing/history", "/company/promotions", "/company/inventory/batches", "/company/inventory/movements", "/company/inventory/transfers", "/company/inventory/alerts", "/company/inventory/recalls", "/company/inventory/summary", "/company/warehouses", "/company/orders", "/company/shipments", "/company/delivery-partners", "/company/customers", "/company/contracts", "/company/invoices", "/company/credit-notes", "/company/payments", "/company/refunds", "/company/settlements", "/company/finance/summary", "/company/finance/tax-summary", "/company/returns", "/company/disputes", "/company/reviews", "/company/rfqs", "/company/employees", "/company/roles", "/company/conversations", "/company/support/tickets", "/company/search?q=para", "/company/analytics/overview", "/company/reports/monthly-sales", "/company/reports/product-performance", "/company/reports/inventory-turnover", "/company/reports/expiry-losses", "/company/reports/outstanding-payments", "/organization", "/organization/licenses", "/organization/branches", "/organization/api-keys", "/organization/webhooks", "/organization/payout-account", "/notifications", "/notifications/unread-count", "/me", "/me/notification-preferences", "/catalog/categories"]
const BUYER = ["/buyer/organization", "/buyer/organization/licenses", "/buyer/branches", "/buyer/addresses", "/buyer/approval-rules", "/buyer/employees", "/buyer/cart", "/buyer/orders", "/buyer/purchase-orders", "/buyer/goods-receipts", "/buyer/inventory/items", "/buyer/inventory/movements", "/buyer/inventory/summary", "/buyer/reorder/suggestions", "/buyer/invoices", "/buyer/payments", "/buyer/credit-notes", "/buyer/refunds", "/buyer/credit-accounts", "/buyer/finance/summary", "/buyer/returns", "/buyer/disputes", "/buyer/reviews", "/buyer/suppliers", "/buyer/favourites/products", "/buyer/rfqs", "/buyer/conversations", "/buyer/support/tickets", "/buyer/analytics/overview", "/buyer/reports/spend-summary", "/buyer/reports/spend-by-supplier", "/buyer/reports/savings", "/buyer/reports/payables", "/buyer/reports/inventory-expiry", "/buyer/reports/approvals", "/marketplace/home", "/marketplace/categories", "/marketplace/products", "/marketplace/products?q=para&sort=price_asc", "/marketplace/suggest?q=pa", "/marketplace/suppliers"]
const ADMIN = ["/admin/companies", "/admin/buyers", "/admin/organizations", "/admin/licenses", "/admin/products", "/admin/products/duplicate-clusters", "/admin/catalog/categories", "/admin/catalog/generics", "/admin/catalog/brands", "/admin/catalog/dosage-forms", "/admin/orders", "/admin/disputes", "/admin/returns", "/admin/recalls", "/admin/compliance/summary", "/admin/compliance/suspicious", "/admin/compliance/notices", "/admin/compliance/rules", "/admin/audit", "/admin/audit/verify", "/admin/settings", "/admin/admins", "/admin/admins/roles", "/admin/admins/login-events", "/admin/search?q=para", "/admin/finance/transactions", "/admin/finance/invoices", "/admin/finance/refunds", "/admin/finance/settlements", "/admin/finance/balances", "/admin/finance/adjustments", "/admin/finance/reconciliation", "/admin/commissions/rules", "/admin/commissions/ledger", "/admin/subscriptions", "/admin/subscriptions/plans", "/admin/subscriptions/invoices", "/admin/promotions/banners", "/admin/promotions/placements", "/admin/promotions/coupons", "/admin/promotions/seller", "/admin/logistics/partners", "/admin/logistics/shipments", "/admin/logistics/excursions", "/admin/logistics/warehouses", "/admin/logistics/performance", "/admin/communications/templates", "/admin/communications/announcements", "/admin/support/tickets", "/admin/analytics/overview", "/admin/reports/gmv", "/admin/reports/net-revenue", "/admin/reports/refunds", "/admin/reports/settlements", "/admin/reports/tax", "/admin/reports/reconciliation"]

describe("route smoke test (no 5xx on any list/summary endpoint)", () => {
  it("seller, buyer and admin endpoints respond without server errors", async () => {
    const s = await makeSeller()
    const p = await makeProduct(s.org._id)
    await makeBatch(p, s.warehouse._id, 25)
    const b = await makeBuyer()
    const admin = await makeUser("admin", null, "super_admin")
    const failures: string[] = []
    for (const [auth, paths] of [[s.owner.auth, SELLER], [b.owner.auth, BUYER], [admin.auth, ADMIN]] as const) {
      for (const path of paths) {
        const r = await api().get(`${P}${path}`).set("Authorization", auth)
        if (r.status >= 500 || r.status === 404) failures.push(`${r.status} ${path} ${JSON.stringify(r.body?.error ?? {}).slice(0, 160)}`)
      }
    }
    expect(failures).toEqual([])
  })

  it("multi-supplier cart prices every line on the server, and settings updates work end to end", async () => {
    const s1 = await makeSeller()
    const s2 = await makeSeller()
    const p1 = await makeProduct(s1.org._id)
    const p2 = await makeProduct(s1.org._id, { wholesalePrice: 9000 })
    const p3 = await makeProduct(s2.org._id)
    const b = await makeBuyer()
    // The compare endpoint was removed from the marketplace.
    expect((await api().post(`${P}/marketplace/compare`).set("Authorization", b.owner.auth).send({ productIds: [String(p1._id), String(p2._id)] })).status).toBe(404)
    for (const p of [p1, p2, p3]) {
      const r = await api().post(`${P}/buyer/cart/items`).set("Authorization", b.owner.auth).send({ productId: String(p._id), quantity: 10 })
      expect(r.status).toBe(200)
    }
    // Adding the same product again increases its quantity instead of duplicating the line.
    const again = await api().post(`${P}/buyer/cart/items`).set("Authorization", b.owner.auth).send({ productId: String(p1._id), quantity: 5 })
    const cart = again.body.data
    expect(cart.groups).toHaveLength(2)
    const lines = cart.groups.flatMap((g: { items: { product: { id: string }; quantity: number; total: number }[] }) => g.items)
    expect(lines).toHaveLength(3)
    expect(lines.find((l: { product: { id: string } }) => l.product.id === String(p1._id)).quantity).toBe(15)
    const round = (n: number) => Math.round(n * 100) / 100
    expect(round(cart.groups.reduce((a: number, g: { total: number }) => a + g.total, 0))).toBe(round(cart.totals.total))
    expect(cart.totals.total).toBeGreaterThan(0)
    const admin = await makeUser("admin", null, "super_admin")
    const sid = JSON.parse(Buffer.from(admin.auth.slice(7).split(".")[1], "base64url").toString()).sid
    const upd = await api().patch(`${P}/admin/settings/policies`).set("Authorization", admin.auth).set("X-Step-Up-Token", signStepUp(String(admin.user._id), sid)).send({ maxDiscountPct: 25 })
    expect(upd.status).toBe(200)
    expect(upd.body.data.policies.maxDiscountPct).toBe(25)
    const bad = await api().patch(`${P}/admin/settings/security`).set("Authorization", admin.auth).set("X-Step-Up-Token", signStepUp(String(admin.user._id), sid)).send({ mfaRequiredForAdmins: false })
    expect(bad.status).toBe(422)
  })

  it("rejects operator injection in query and body", async () => {
    const s = await makeSeller()
    const r = await api().get(`${P}/company/products?status[$ne]=x`).set("Authorization", s.owner.auth)
    expect(r.status).toBe(400)
    const r2 = await api().post(`${P}/auth/login`).set("X-Client-App", "buyer-portal").send({ email: { $gt: "" }, password: "x" })
    expect(r2.status).toBeGreaterThanOrEqual(400)
    expect(r2.status).toBeLessThan(500)
  })
})
