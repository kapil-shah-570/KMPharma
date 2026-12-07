import { describe, expect, it } from "vitest"
import { Invoice, Payment } from "../src/modules/finance/finance.models.js"
import { Notification } from "../src/modules/notifications/notification.model.js"
import { SellerOrder } from "../src/modules/orders/order.models.js"
import { api, makeBatch, makeBuyer, makeProduct, makeSeller } from "./factories.js"

const P = "/api/v1"

async function placedOrder() {
  const s = await makeSeller()
  const p = await makeProduct(s.org._id)
  await makeBatch(p, s.warehouse._id, 50)
  const b = await makeBuyer()
  await api().post(`${P}/buyer/cart/items`).set("Authorization", b.owner.auth).send({ productId: String(p._id), quantity: 5 })
  const co = await api().post(`${P}/buyer/checkout`).set("Authorization", b.owner.auth).send({})
  const place = await api().post(`${P}/buyer/checkout/${co.body.data.id}/place`).set("Authorization", b.owner.auth).send({ paymentMethod: "bank_transfer", useCreditFor: [], acceptTerms: true })
  expect(place.status).toBe(200)
  const so = (await SellerOrder.findOne({ sellerOrgId: s.org._id }))!
  return { s, b, so }
}

describe("automatic billing", () => {
  it("issues the invoice and delivers the bill (email with PDF + SMS + in-app) once payment is verified", async () => {
    const { s, b, so } = await placedOrder()
    expect(so.invoiceId).toBeUndefined()
    const pay = (await Payment.findOne({ sellerOrderIds: so._id }))!
    expect((await api().post(`${P}/company/payments/${pay._id}/verify`).set("Authorization", s.owner.auth).send({ decision: "approve" })).status).toBe(200)
    const fresh = (await SellerOrder.findById(so._id))!
    expect(fresh.invoiceId).toBeTruthy()
    const inv = (await Invoice.findById(fresh.invoiceId))!
    expect(inv.status).toBe("paid")
    expect(inv.paid).toBe(inv.total)
    expect(inv.emailedAt).toBeTruthy() // bill delivered
    expect(await Notification.exists({ userId: b.owner.user._id, type: "invoice.issued" })).toBeTruthy()
    // The buyer can download it.
    const pdf = await api().get(`${P}/buyer/invoices/${inv._id}/pdf`).set("Authorization", b.owner.auth)
    expect(pdf.headers["content-type"]).toBe("application/pdf")
    // Finance lists carry the references the portals render (these pages crashed on bare ids before).
    const list = await api().get(`${P}/buyer/invoices`).set("Authorization", b.owner.auth)
    expect(list.body.data[0]).toMatchObject({ supplier: { id: String(s.org._id), name: s.org.legalName }, order: { id: String(so._id), number: so.number } })
    const pays = await api().get(`${P}/company/payments`).set("Authorization", s.owner.auth)
    expect(pays.body.data[0].buyer.name).toBe(b.org.legalName)
    const sellerInv = await api().get(`${P}/company/invoices`).set("Authorization", s.owner.auth)
    expect(sellerInv.body.data[0].buyer.name).toBe(b.org.legalName)
  })

  it("voids the bill if the paid order is later cancelled", async () => {
    const { s, so } = await placedOrder()
    const pay = (await Payment.findOne({ sellerOrderIds: so._id }))!
    await api().post(`${P}/company/payments/${pay._id}/verify`).set("Authorization", s.owner.auth).send({ decision: "approve" })
    expect((await api().post(`${P}/company/orders/${so._id}/reject`).set("Authorization", s.owner.auth).send({ reason: "Out of stock" })).status).toBe(200)
    expect((await Invoice.findById((await SellerOrder.findById(so._id))!.invoiceId))!.status).toBe("void")
  })
})

describe("live tracking", () => {
  it("seller shares location and ETA; the buyer sees it on the tracking page", async () => {
    const { s, b, so } = await placedOrder()
    await api().post(`${P}/company/orders/${so._id}/confirm`).set("Authorization", s.owner.auth).send({})
    const ship = await api().post(`${P}/company/shipments`).set("Authorization", s.owner.auth).send({ orderId: String(so._id), warehouseId: String(s.warehouse._id), items: [{ orderItemId: String(so.items[0]._id), quantity: 5 }], coldChain: false, documentIds: [] })
    expect(ship.status).toBe(201)
    const id = ship.body.data.id
    // Not trackable until picked up.
    expect((await api().post(`${P}/company/shipments/${id}/location`).set("Authorization", s.owner.auth).send({ label: "Warehouse" })).status).toBe(409)
    await api().post(`${P}/company/shipments/${id}/status`).set("Authorization", s.owner.auth).send({ status: "in_transit" })
    const eta = new Date(Date.now() + 3 * 3600e3).toISOString()
    const loc = await api().post(`${P}/company/shipments/${id}/location`).set("Authorization", s.owner.auth).send({ lat: 27.7172, lng: 85.324, label: "Kalanki, Kathmandu", eta })
    expect(loc.status).toBe(200)
    await api().post(`${P}/company/shipments/${id}/location`).set("Authorization", s.owner.auth).send({ lat: 27.7, lng: 85.31 })
    const t = await api().get(`${P}/buyer/shipments/${id}/tracking`).set("Authorization", b.owner.auth)
    expect(t.status).toBe(200)
    expect(t.body.data.currentLocation).toMatchObject({ lat: 27.7, lng: 85.31, label: "Kalanki, Kathmandu" })
    expect(t.body.data.route).toHaveLength(2)
    expect(new Date(t.body.data.eta).toISOString()).toBe(eta)
    expect(t.body.data.events.some((e: { location?: string }) => e.location === "Kalanki, Kathmandu")).toBe(true)
    // Another buyer cannot track it.
    expect((await api().get(`${P}/buyer/shipments/${id}/tracking`).set("Authorization", (await makeBuyer()).owner.auth)).status).toBe(404)
  })
})
