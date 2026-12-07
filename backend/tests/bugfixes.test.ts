import { describe, expect, it } from "vitest"
import { Contract } from "../src/modules/commerce/models.js"
import { Payment } from "../src/modules/finance/finance.models.js"
import { FileObject } from "../src/modules/files/file.model.js"
import { Order, SellerOrder } from "../src/modules/orders/order.models.js"
import { applyBulkOffers, quoteLine, type LineContext, type PromotionInput } from "../src/modules/pricing/engine.js"
import { PriceRule, Promotion } from "../src/modules/pricing/pricing.models.js"
import { api, makeBatch, makeBuyer, makeProduct, makeSeller } from "./factories.js"

/** Regression tests for bugs found in the code review. */
const P = "/api/v1"
const at = new Date("2026-06-01T00:00:00Z")
const ctx = (o: Partial<LineContext> = {}): LineContext => ({ productId: "p1", prescriptionClass: "otc", basePrice: 10_000, mrp: 15_000, minOrderQty: 1, taxRate: 0, taxInclusive: false, taxable: false, quantity: 10, buyerOrgId: "b1", buyerCategory: "pharmacy", at, maxDiscountPct: 100, ...o })
const promo = (o: Partial<PromotionInput>): PromotionInput => ({ id: "pr1", name: "Promo", type: "percentage", value: 10, startsAt: new Date("2026-01-01"), endsAt: new Date("2026-12-31"), usedCount: 0, status: "active", ...o })

async function placeOrder(buyer: Awaited<ReturnType<typeof makeBuyer>>, items: { productId: unknown; quantity: number }[], paymentMethod = "bank_transfer") {
  for (const it of items) await api().post(`${P}/buyer/cart/items`).set("Authorization", buyer.owner.auth).send({ productId: String(it.productId), quantity: it.quantity })
  const co = await api().post(`${P}/buyer/checkout`).set("Authorization", buyer.owner.auth).send({})
  expect(co.status).toBe(201)
  return api().post(`${P}/buyer/checkout/${co.body.data.id}/place`).set("Authorization", buyer.owner.auth).send({ paymentMethod, useCreditFor: [], acceptTerms: true })
}

describe("pricing engine fixes", () => {
  it("fixed_amount promotions are NPR per unit (major units), not paisa", () => {
    const q = quoteLine(ctx(), [], [promo({ type: "fixed_amount", value: 5 })])
    expect(q.discount).toBe(5_000) // NPR 5 × 10 units = NPR 50
  })

  it("bulk offers skip contract-priced, controlled and uncovered lines", () => {
    const covered = quoteLine(ctx({ productId: "a" }), [], [])
    const controlled = quoteLine(ctx({ productId: "b", prescriptionClass: "controlled" }), [], [])
    const contract = { ...quoteLine(ctx({ productId: "c" }), [], []), priceSource: "contract" as const }
    const uncovered = quoteLine(ctx({ productId: "d" }), [], [])
    const bulk = promo({ type: "bulk_order", value: 10, minOrderValue: 1, productIds: ["a", "b", "c"] })
    const [a, b, c, d] = applyBulkOffers([covered, controlled, contract, uncovered], [bulk], { at, buyerOrgId: "b1", buyerCategory: "pharmacy", maxDiscountPct: 100 })
    expect(a.discount).toBe(10_000)
    expect(b.discount).toBe(0)
    expect(c.discount).toBe(0)
    expect(d.discount).toBe(0)
  })
})

describe("cross-tenant protections", () => {
  it("a draft contract cannot be patched to price another seller's product", async () => {
    const s = await makeSeller(), other = await makeSeller()
    const mine = await makeProduct(s.org._id), theirs = await makeProduct(other.org._id)
    const b = await makeBuyer()
    const c = await api().post(`${P}/company/contracts`).set("Authorization", s.owner.auth).send({ buyerId: String(b.org._id), title: "Annual", startsAt: "2026-01-01", endsAt: "2027-01-01", items: [{ productId: String(mine._id), unitPrice: 50, committedQty: 10 }] })
    expect(c.status).toBe(201)
    const patch = await api().patch(`${P}/company/contracts/${c.body.data.id}`).set("Authorization", s.owner.auth).send({ items: [{ productId: String(theirs._id), unitPrice: 0, committedQty: 10 }] })
    expect(patch.status).toBe(404)
    expect((await Contract.findById(c.body.data.id))!.items[0].productId!.toString()).toBe(String(mine._id))
  })

  it("price rules created by another organization never price a product", async () => {
    const s = await makeSeller(), attacker = await makeSeller()
    const p = await makeProduct(s.org._id)
    await makeBatch(p, s.warehouse._id, 100)
    const b = await makeBuyer()
    await PriceRule.create({ orgId: attacker.org._id, name: "x", type: "contract", productId: p._id, customerId: b.org._id, tiers: [{ minQty: 1, unitPrice: 1 }], effectiveFrom: new Date(Date.now() - 864e5), priority: 90 })
    const q = await api().post(`${P}/buyer/pricing/quote`).set("Authorization", b.owner.auth).send({ productId: String(p._id), quantity: 1 })
    expect(q.status).toBe(200)
    expect(q.body.data.unitPrice).toBe(100)
  })

  it("RFQ edits and buyer logos cannot reference another organization's files", async () => {
    const victim = await makeBuyer(), b = await makeBuyer()
    const secret = await FileObject.create({ orgId: victim.org._id, uploadedBy: victim.owner.user._id, portal: "buyer", purpose: "license", visibility: "private", key: "k/secret.pdf", name: "secret.pdf", mimeType: "application/pdf", size: 10 })
    const rfq = await api().post(`${P}/buyer/rfqs`).set("Authorization", b.owner.auth).send({ title: "Need stock", closesAt: new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10), visibility: "open", items: [{ productName: "Paracetamol", quantity: 10 }] })
    expect(rfq.status).toBe(201)
    const patch = await api().patch(`${P}/buyer/rfqs/${rfq.body.data.id}`).set("Authorization", b.owner.auth).send({ attachmentIds: [String(secret._id)] })
    expect(patch.status).toBe(403)
    const logo = await api().patch(`${P}/buyer/organization`).set("Authorization", b.owner.auth).send({ logoFileId: String(secret._id) })
    expect(logo.status).toBe(403)
  })
})

describe("orders & payments fixes", () => {
  it("promotion usage limits are enforced at checkout", async () => {
    const s = await makeSeller()
    const p = await makeProduct(s.org._id)
    await makeBatch(p, s.warehouse._id, 100)
    const promotion = await Promotion.create({ orgId: s.org._id, name: "Launch", type: "percentage", value: 10, productIds: [p._id], startsAt: new Date(Date.now() - 864e5), endsAt: new Date(Date.now() + 864e5), usageLimit: 1, status: "active" })
    const first = await placeOrder(await makeBuyer(), [{ productId: p._id, quantity: 1 }])
    expect(first.status).toBe(200)
    expect((await Promotion.findById(promotion._id))!.usedCount).toBe(1)
    const q = await api().post(`${P}/buyer/pricing/quote`).set("Authorization", (await makeBuyer()).owner.auth).send({ productId: String(p._id), quantity: 1 })
    expect(q.body.data.unitPrice).toBe(100)
    expect(q.body.data.lineSubtotal).toBe(100)
    expect(q.body.data.discounts).toHaveLength(0)
  })

  it("offline payments are per supplier: one seller cannot mark another seller's order paid", async () => {
    const s1 = await makeSeller(), s2 = await makeSeller()
    const p1 = await makeProduct(s1.org._id), p2 = await makeProduct(s2.org._id)
    await makeBatch(p1, s1.warehouse._id, 10)
    await makeBatch(p2, s2.warehouse._id, 10)
    const b = await makeBuyer()
    const place = await placeOrder(b, [{ productId: p1._id, quantity: 1 }, { productId: p2._id, quantity: 1 }])
    expect(place.status).toBe(200)
    const pays = await Payment.find({ buyerOrgId: b.org._id })
    expect(pays).toHaveLength(2)
    const pay1 = pays.find((p) => String(p.sellerOrgId) === String(s1.org._id))!
    expect((await api().post(`${P}/company/payments/${pay1._id}/verify`).set("Authorization", s1.owner.auth).send({ decision: "approve" })).status).toBe(200)
    expect((await SellerOrder.findOne({ sellerOrgId: s1.org._id }))!.paymentStatus).toBe("paid")
    expect((await SellerOrder.findOne({ sellerOrgId: s2.org._id }))!.paymentStatus).toBe("unpaid")
    // Seller 1 cannot see or act on seller 2's payment.
    const pay2 = pays.find((p) => String(p.sellerOrgId) === String(s2.org._id))!
    expect((await api().post(`${P}/company/payments/${pay2._id}/verify`).set("Authorization", s1.owner.auth).send({ decision: "reject" })).status).toBe(404)
  })

  it("a legacy multi-supplier offline payment is split so only the verifying seller's orders are settled", async () => {
    const s1 = await makeSeller(), s2 = await makeSeller()
    const p1 = await makeProduct(s1.org._id), p2 = await makeProduct(s2.org._id)
    await makeBatch(p1, s1.warehouse._id, 10)
    await makeBatch(p2, s2.warehouse._id, 10)
    const b = await makeBuyer()
    await placeOrder(b, [{ productId: p1._id, quantity: 1 }, { productId: p2._id, quantity: 1 }])
    const sos = await SellerOrder.find({ buyerOrgId: b.org._id })
    await Payment.deleteMany({ buyerOrgId: b.org._id })
    const legacy = await Payment.create({ reference: "PAY-LEGACY-1", gateway: "bank_transfer", type: "order_payment", buyerOrgId: b.org._id, orderId: sos[0].orderId, sellerOrderIds: sos.map((s) => s._id), amount: sos.reduce((a, s) => a + s.total, 0), status: "pending" })
    expect((await api().post(`${P}/company/payments/${legacy._id}/verify`).set("Authorization", s1.owner.auth).send({ decision: "approve" })).status).toBe(200)
    expect((await SellerOrder.findOne({ sellerOrgId: s1.org._id }))!.paymentStatus).toBe("paid")
    expect((await SellerOrder.findOne({ sellerOrgId: s2.org._id }))!.paymentStatus).toBe("unpaid")
    const rest = await Payment.findById(legacy._id)
    expect(rest!.status).toBe("pending")
    expect(rest!.sellerOrderIds.map(String)).toEqual([String(sos.find((s) => String(s.sellerOrgId) === String(s2.org._id))!._id)])
  })

  it("orders placed on hold by an admin cannot be confirmed by the seller", async () => {
    const s = await makeSeller()
    const p = await makeProduct(s.org._id)
    await makeBatch(p, s.warehouse._id, 10)
    await placeOrder(await makeBuyer(), [{ productId: p._id, quantity: 1 }])
    const so = (await SellerOrder.findOne({ sellerOrgId: s.org._id }))!
    await Order.updateOne({ _id: so.orderId }, { onHold: true, holdReason: "Compliance check" })
    const res = await api().post(`${P}/company/orders/${so._id}/confirm`).set("Authorization", s.owner.auth).send({})
    expect(res.status).toBe(409)
    expect(res.body.error.message).toMatch(/on hold/)
  })

  it("price sorting is not broken for buyers after an anonymous visitor asks for it", async () => {
    const s = await makeSeller()
    await makeProduct(s.org._id, { wholesalePrice: 9_000 })
    await makeProduct(s.org._id, { wholesalePrice: 1_000 })
    await makeProduct(s.org._id, { wholesalePrice: 5_000 })
    expect((await api().get(`${P}/marketplace/products?sort=price_asc&supplier=${s.org._id}`)).status).toBe(200)
    const b = await makeBuyer()
    const res = await api().get(`${P}/marketplace/products?sort=price_asc&supplier=${s.org._id}`).set("Authorization", b.owner.auth)
    expect(res.body.data.items.map((i: { price: { basePrice: number } }) => i.price.basePrice)).toEqual([10, 50, 90])
  })
})

describe("serialization", () => {
  it("core identity models are serialized by the global plugin (id, no _id/__v, money in NPR)", async () => {
    const b = await makeBuyer()
    const branches = await api().get(`${P}/buyer/branches`).set("Authorization", b.owner.auth)
    expect(branches.status).toBe(200)
    expect(branches.body.data[0].id).toBe(String(b.branch._id))
    expect(branches.body.data[0]._id).toBeUndefined()
    expect(branches.body.data[0].__v).toBeUndefined()
    const s = await makeSeller()
    await api().patch(`${P}/organization`).set("Authorization", s.owner.auth).send({ minOrderValue: 500 })
    const org = await api().get(`${P}/organization`).set("Authorization", s.owner.auth)
    expect(org.body.data.id).toBe(String(s.org._id))
    expect(org.body.data.minOrderValue).toBe(500)
    expect(JSON.stringify(org.body.data)).not.toContain("accountNumberEnc")
  })
})
