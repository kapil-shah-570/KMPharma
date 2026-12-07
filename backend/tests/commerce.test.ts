import { describe, expect, it } from "vitest"
import { gatewayTestDoubles, esewaSign } from "../src/integrations/gateways.js"
import { appendAudit, AuditLog, verifyChain } from "../src/modules/audit/audit.model.js"
import { LedgerEntry, Payment, Refund, Settlement } from "../src/modules/finance/finance.models.js"
import { generateSettlements } from "../src/modules/finance/settlement.service.js"
import { Batch, StockReservation } from "../src/modules/inventory/inventory.models.js"
import { SellerOrder } from "../src/modules/orders/order.models.js"
import { api, makeBatch, makeBuyer, makeProduct, makeSeller, makeUser } from "./factories.js"

const P = "/api/v1"

async function addAndCheckout(buyer: Awaited<ReturnType<typeof makeBuyer>>, productId: unknown, quantity: number, extra: Record<string, unknown> = {}) {
  const add = await api().post(`${P}/buyer/cart/items`).set("Authorization", buyer.owner.auth).send({ productId: String(productId), quantity, ...extra })
  expect(add.status).toBe(200)
  return api().post(`${P}/buyer/checkout`).set("Authorization", buyer.owner.auth).send({})
}

describe("cart & checkout", () => {
  it("ignores any client-sent price and prices on the server", async () => {
    const s = await makeSeller()
    const p = await makeProduct(s.org._id)
    await makeBatch(p, s.warehouse._id, 100)
    const b = await makeBuyer()
    const res = await api().post(`${P}/buyer/cart/items`).set("Authorization", b.owner.auth).send({ productId: String(p._id), quantity: 10, unitPrice: 1, total: 1 })
    expect(res.status).toBe(200)
    const item = res.body.data.groups[0].items[0]
    expect(item.unitPrice).toBe(100)
    expect(item.total).toBe(1130) // 10 × 100 + 13% VAT
  })

  it("reserves stock FEFO on checkout and places one sub-order per supplier with an immutable price snapshot", async () => {
    const s1 = await makeSeller(), s2 = await makeSeller()
    const p1 = await makeProduct(s1.org._id), p2 = await makeProduct(s2.org._id, { wholesalePrice: 5000, mrp: 8000 })
    const late = await makeBatch(p1, s1.warehouse._id, 50, { expiresAt: new Date(Date.now() + 900 * 864e5) })
    const early = await makeBatch(p1, s1.warehouse._id, 50, { expiresAt: new Date(Date.now() + 400 * 864e5) })
    await makeBatch(p2, s2.warehouse._id, 50)
    const b = await makeBuyer()
    await api().post(`${P}/buyer/cart/items`).set("Authorization", b.owner.auth).send({ productId: String(p1._id), quantity: 30 })
    const co = await addAndCheckout(b, p2._id, 4)
    expect(co.status).toBe(201)
    expect((await Batch.findById(early._id))!.reserved).toBe(30)
    expect((await Batch.findById(late._id))!.reserved).toBe(0)

    await api().patch(`${P}/buyer/checkout/${co.body.data.id}`).set("Authorization", b.owner.auth).send({ addressId: String(b.address._id) })
    const place = await api().post(`${P}/buyer/checkout/${co.body.data.id}/place`).set("Authorization", b.owner.auth).set("Idempotency-Key", "place-test-0001").send({ paymentMethod: "bank_transfer", useCreditFor: [], acceptTerms: true })
    expect(place.status).toBe(200)
    expect(place.body.data.orders).toHaveLength(2)
    const so = await SellerOrder.findOne({ sellerOrgId: s1.org._id })
    expect(so!.items[0].unitPrice).toBe(10000)
    expect(so!.items[0].allocations[0].batchNumber).toBe(early.batchNumber)
    // Later price changes don't alter the order.
    p1.wholesalePrice = 20000
    await p1.save()
    expect((await SellerOrder.findById(so!._id))!.items[0].unitPrice).toBe(10000)
    // Idempotent replay returns the same result without creating new orders.
    const again = await api().post(`${P}/buyer/checkout/${co.body.data.id}/place`).set("Authorization", b.owner.auth).set("Idempotency-Key", "place-test-0001").send({ paymentMethod: "bank_transfer", useCreditFor: [], acceptTerms: true })
    expect(again.body.data.purchaseOrderNumber).toBe(place.body.data.purchaseOrderNumber)
    expect(await SellerOrder.countDocuments({ buyerOrgId: b.org._id })).toBe(2)
  })

  it("never oversells under concurrent checkouts", async () => {
    const s = await makeSeller()
    const p = await makeProduct(s.org._id)
    const batch = await makeBatch(p, s.warehouse._id, 10)
    const buyers = await Promise.all(Array.from({ length: 5 }, () => makeBuyer()))
    for (const b of buyers) await api().post(`${P}/buyer/cart/items`).set("Authorization", b.owner.auth).send({ productId: String(p._id), quantity: 4 })
    await Promise.all(buyers.map((b) => api().post(`${P}/buyer/checkout`).set("Authorization", b.owner.auth).send({})))
    const reserved = await StockReservation.aggregate([{ $match: { batchId: batch._id, status: "held" } }, { $group: { _id: null, q: { $sum: "$quantity" } } }])
    const fresh = await Batch.findById(batch._id)
    expect(fresh!.reserved).toBeLessThanOrEqual(10)
    expect(reserved[0]?.q ?? 0).toBe(fresh!.reserved)
    expect(fresh!.reserved % 4).toBe(0) // whole-line reservations only (2 winners × 4)
  })

  it("blocks buyers whose licenses do not cover the product class", async () => {
    const s = await makeSeller()
    const p = await makeProduct(s.org._id, { prescriptionClass: "controlled", restricted: true, restriction: { allowedBuyerTypes: ["retail_pharmacy"] } })
    await makeBatch(p, s.warehouse._id, 10)
    const b = await makeBuyer({ eligibility: { otc: true, prescription: true, controlled: false, narcotic: false } })
    const cart = await api().post(`${P}/buyer/cart/items`).set("Authorization", b.owner.auth).send({ productId: String(p._id), quantity: 1 })
    expect(cart.body.data.validation.valid).toBe(false)
    expect(cart.body.data.validation.issues[0].code).toBe("NOT_ELIGIBLE")
    const co = await api().post(`${P}/buyer/checkout`).set("Authorization", b.owner.auth).send({})
    await api().patch(`${P}/buyer/checkout/${co.body.data.id}`).set("Authorization", b.owner.auth).send({ addressId: String(b.address._id) })
    const place = await api().post(`${P}/buyer/checkout/${co.body.data.id}/place`).set("Authorization", b.owner.auth).send({ paymentMethod: "bank_transfer", useCreditFor: [], acceptTerms: true })
    expect(place.status).toBe(403)
    expect(place.body.error.code).toBe("NOT_ELIGIBLE")
  })
})

describe("payments", () => {
  async function gatewayOrder() {
    const s = await makeSeller()
    const p = await makeProduct(s.org._id)
    await makeBatch(p, s.warehouse._id, 20)
    const b = await makeBuyer()
    const co = await addAndCheckout(b, p._id, 2)
    await api().patch(`${P}/buyer/checkout/${co.body.data.id}`).set("Authorization", b.owner.auth).send({ addressId: String(b.address._id) })
    const place = await api().post(`${P}/buyer/checkout/${co.body.data.id}/place`).set("Authorization", b.owner.auth).send({ paymentMethod: "gateway", provider: "esewa", useCreditFor: [], acceptTerms: true })
    expect(place.body.data.status).toBe("awaiting_payment")
    const pay = await Payment.findOne({ checkoutId: co.body.data.id })
    return { pay: pay!, b, s }
  }
  const cb = (fields: Record<string, string>) => {
    const f = { ...fields, signed_field_names: "transaction_code,status,total_amount,transaction_uuid,product_code,signed_field_names" }
    return Buffer.from(JSON.stringify({ ...f, signature: esewaSign(f, f.signed_field_names.split(",")) })).toString("base64")
  }

  it("does not mark an order paid on redirect alone; requires a valid signature and a server-side status check", async () => {
    const { pay } = await gatewayOrder()
    const total = (pay.amount / 100).toFixed(2)
    // Forged callback (bad signature) is rejected.
    const forged = Buffer.from(JSON.stringify({ transaction_code: "X", status: "COMPLETE", total_amount: total, transaction_uuid: pay.reference, product_code: "EPAYTEST", signed_field_names: "transaction_code,status,total_amount,transaction_uuid,product_code,signed_field_names", signature: "AAAA" })).toString("base64")
    await api().get(`${P}/payments/return/esewa`).query({ data: forged })
    expect((await Payment.findById(pay._id))!.status).toBe("pending")
    // Valid signature but gateway says PENDING: still not paid.
    gatewayTestDoubles.esewaStatus = async () => ({ status: "PENDING", raw: {} })
    await api().get(`${P}/payments/return/esewa`).query({ data: cb({ transaction_code: "T1", status: "COMPLETE", total_amount: total, transaction_uuid: pay.reference, product_code: "EPAYTEST" }) })
    expect((await Payment.findById(pay._id))!.status).toBe("pending")
    // Gateway confirms: paid exactly once even if the callback is replayed.
    gatewayTestDoubles.esewaStatus = async () => ({ status: "COMPLETE", refId: "REF-1", raw: {} })
    const data = cb({ transaction_code: "T1", status: "COMPLETE", total_amount: total, transaction_uuid: pay.reference, product_code: "EPAYTEST" })
    const r = await api().get(`${P}/payments/return/esewa`).query({ data })
    expect(r.status).toBe(303)
    await api().get(`${P}/payments/return/esewa`).query({ data })
    const after = await Payment.findById(pay._id)
    expect(after!.status).toBe("success")
    expect((await SellerOrder.find({ _id: { $in: after!.sellerOrderIds } })).every((s) => s.paymentStatus === "paid")).toBe(true)
    gatewayTestDoubles.esewaStatus = undefined
  })

  it("rejects Khalti payments whose verified amount does not match", async () => {
    const { pay } = await gatewayOrder()
    await Payment.updateOne({ _id: pay._id }, { gateway: "khalti", raw: { pidx: "PIDX1" } })
    gatewayTestDoubles.khaltiLookup = async () => ({ status: "Completed", totalAmount: pay.amount - 100, transactionId: "K1", raw: {} })
    await api().get(`${P}/payments/return/khalti`).query({ pidx: "PIDX1", purchase_order_id: pay.reference })
    expect((await Payment.findById(pay._id))!.status).toBe("disputed")
    gatewayTestDoubles.khaltiLookup = undefined
  })

  it("online-payment orders cannot ship before payment is verified", async () => {
    const { pay, s } = await gatewayOrder()
    const soId = String(pay.sellerOrderIds[0])
    await api().post(`${P}/company/orders/${soId}/confirm`).set("Authorization", s.owner.auth).send({})
    const so = await SellerOrder.findById(soId)
    const ship = await api().post(`${P}/company/shipments`).set("Authorization", s.owner.auth).send({ orderId: soId, warehouseId: String(s.warehouse._id), items: [{ orderItemId: String(so!.items[0]._id), quantity: 2 }], coldChain: false, documentIds: [] })
    expect(ship.status).toBe(409)
    expect(ship.body.error.message).toMatch(/Payment/)
  })
})

describe("fulfilment, returns & finance", () => {
  async function deliveredOrder() {
    const s = await makeSeller()
    const p = await makeProduct(s.org._id)
    const batch = await makeBatch(p, s.warehouse._id, 50)
    const b = await makeBuyer()
    const co = await addAndCheckout(b, p._id, 10)
    await api().patch(`${P}/buyer/checkout/${co.body.data.id}`).set("Authorization", b.owner.auth).send({ addressId: String(b.address._id) })
    const place = await api().post(`${P}/buyer/checkout/${co.body.data.id}/place`).set("Authorization", b.owner.auth).send({ paymentMethod: "cash_on_delivery", useCreditFor: [], acceptTerms: true })
    const soId = place.body.data.orders[0].id
    expect((await api().post(`${P}/company/orders/${soId}/confirm`).set("Authorization", s.owner.auth).send({})).status).toBe(200)
    const so = await SellerOrder.findById(soId)
    const ship = await api().post(`${P}/company/shipments`).set("Authorization", s.owner.auth).send({ orderId: soId, warehouseId: String(s.warehouse._id), items: [{ orderItemId: String(so!.items[0]._id), quantity: 10 }], coldChain: false, documentIds: [] })
    expect(ship.status).toBe(201)
    expect((await Batch.findById(batch._id))!.quantity).toBe(40)
    expect((await Batch.findById(batch._id))!.reserved).toBe(0)
    const del = await api().post(`${P}/company/shipments/${ship.body.data.id}/status`).set("Authorization", s.owner.auth).send({ status: "in_transit" })
    expect(del.status).toBe(200)
    const d2 = await api().post(`${P}/company/shipments/${ship.body.data.id}/status`).set("Authorization", s.owner.auth).send({ status: "delivered", proofOfDelivery: { receivedBy: "Ram", fileIds: [] } })
    expect(d2.status).toBe(200)
    return { s, b, p, batch, soId }
  }

  it("posts sale, commission and fee ledger entries on delivery and issues an invoice", async () => {
    const { s, soId } = await deliveredOrder()
    const so = await SellerOrder.findById(soId)
    expect(so!.status).toBe("delivered")
    expect(so!.invoiceId).toBeTruthy()
    const entries = await LedgerEntry.find({ sellerOrderId: so!._id })
    // Goods + shipping are booked to the seller; with no commission rule seeded nothing is deducted.
    expect(entries.filter((e) => e.type === "sale").reduce((a, e) => a + e.amount, 0)).toBe(so!.total)
    // Posting is idempotent per sub-order.
    const { postDeliveryLedger } = await import("../src/modules/finance/commission.service.js")
    const { withTransaction } = await import("../src/lib/mongo.js")
    await withTransaction((sess) => postDeliveryLedger(so as never, undefined, sess))
    expect(await LedgerEntry.countDocuments({ sellerOrderId: so!._id })).toBe(entries.length)
    void s
  })

  it("returned goods go to quarantine and never back to sellable stock automatically", async () => {
    const { s, b, batch, soId } = await deliveredOrder()
    const so = await SellerOrder.findById(soId)
    const ret = await api().post(`${P}/buyer/returns`).set("Authorization", b.owner.auth).send({ orderId: soId, type: "return", items: [{ orderItemId: String(so!.items[0]._id), quantity: 3, reason: "Damaged packaging" }], attachmentIds: [] })
    expect(ret.status).toBe(201)
    await api().post(`${P}/company/returns/${ret.body.data.id}/approve`).set("Authorization", s.owner.auth).send({})
    const rec = await api().post(`${P}/company/returns/${ret.body.data.id}/receive`).set("Authorization", s.owner.auth).send({ inspection: [{ orderItemId: String(so!.items[0]._id), condition: "resellable", quantity: 3 }] })
    expect(rec.status).toBe(200)
    const after = await Batch.findById(batch._id)
    expect(after!.quantity).toBe(43)
    expect(after!.quarantined).toBe(3)
    expect((after as unknown as { available: number }).available).toBe(40)
    expect(await Refund.countDocuments({ sellerOrderId: so!._id, status: "approved" })).toBe(1)
  })

  it("settlements require a different approver than the preparer (maker-checker)", async () => {
    const { s } = await deliveredOrder()
    await LedgerEntry.updateMany({ sellerOrgId: s.org._id, settlementId: null }, { $set: { settlementId: undefined } }).catch(() => undefined)
    // Make funds available now (payout hold elapsed).
    const { default: mongoose } = await import("mongoose")
    await mongoose.connection.collection("ledgerentries").updateMany({ sellerOrgId: s.org._id }, { $set: { availableAt: new Date(Date.now() - 1000) } })
    const maker = await makeUser("admin", null, "finance_admin")
    const ids = await generateSettlements(new Date(), { id: String(maker.user._id), name: "Maker" })
    const st = await Settlement.findOne({ sellerOrgId: s.org._id })
    expect(ids.length).toBeGreaterThan(0)
    expect(st!.status).toBe("pending_approval")
    const { signStepUp } = await import("../src/modules/auth/tokens.js")
    const sid = JSON.parse(Buffer.from(maker.auth.slice(7).split(".")[1], "base64url").toString()).sid
    const self = await api().post(`${P}/admin/finance/settlements/${st!._id}/approve`).set("Authorization", maker.auth).set("X-Step-Up-Token", signStepUp(String(maker.user._id), sid)).send({})
    expect(self.status).toBe(403)
    const checker = await makeUser("admin", null, "finance_admin")
    const csid = JSON.parse(Buffer.from(checker.auth.slice(7).split(".")[1], "base64url").toString()).sid
    const ok = await api().post(`${P}/admin/finance/settlements/${st!._id}/approve`).set("Authorization", checker.auth).set("X-Step-Up-Token", signStepUp(String(checker.user._id), csid)).send({})
    expect(ok.status).toBe(200)
    expect((await Settlement.findById(st!._id))!.status).toBe("approved")
    // Ledger entries are immutable.
    await expect(LedgerEntry.updateOne({ sellerOrgId: s.org._id }, { amount: 1 })).rejects.toThrow(/immutable/)
  })
})

describe("audit log", () => {
  it("is hash-chained and detects tampering", async () => {
    for (let i = 0; i < 3; i++) await appendAudit({ actor: { id: "t", name: "Test", type: "system" }, action: "test.event", entity: { type: "test", id: String(i) } })
    expect((await verifyChain()).intact).toBe(true)
    await expect(AuditLog.updateOne({}, { action: "tampered" })).rejects.toThrow(/append-only/)
    const { default: mongoose } = await import("mongoose")
    const last = await AuditLog.findOne().sort({ seq: -1 })
    await mongoose.connection.collection("auditlogs").updateOne({ _id: last!._id }, { $set: { action: "tampered" } })
    const v = await verifyChain()
    expect(v.intact).toBe(false)
    expect(v.firstBrokenSeq).toBe(last!.seq)
  })
})
