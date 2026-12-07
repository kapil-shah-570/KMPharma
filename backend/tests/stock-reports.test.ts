import { describe, expect, it } from "vitest"
import { dailyStockReports } from "../src/jobs/tasks.js"
import { StockReport } from "../src/modules/inventory/inventory.models.js"
import { Notification } from "../src/modules/notifications/notification.model.js"
import { api, makeBatch, makeBuyer, makeProduct, makeSeller } from "./factories.js"

const P = "/api/v1"

async function setup() {
  const s = await makeSeller()
  const low = await makeProduct(s.org._id, { name: "Low item" }), none = await makeProduct(s.org._id, { name: "No stock item" })
  const ok = await makeProduct(s.org._id, { name: "Plenty item" }), custom = await makeProduct(s.org._id, { name: "Custom threshold", lowStockThreshold: 100 })
  await makeBatch(low, s.warehouse._id, 5)
  await makeBatch(ok, s.warehouse._id, 50)
  await makeBatch(custom, s.warehouse._id, 50)
  // An open order of 3 units of the "plenty" product: pending in orders and reserved.
  const b = await makeBuyer()
  await api().post(`${P}/buyer/cart/items`).set("Authorization", b.owner.auth).send({ productId: String(ok._id), quantity: 3 })
  const co = await api().post(`${P}/buyer/checkout`).set("Authorization", b.owner.auth).send({})
  expect((await api().post(`${P}/buyer/checkout/${co.body.data.id}/place`).set("Authorization", b.owner.auth).send({ paymentMethod: "bank_transfer", useCreditFor: [], acceptTerms: true })).status).toBe(200)
  return { s, low, none, ok, custom }
}

describe("stock levels & daily reorder report", () => {
  it("shows pending order units, available stock and flags items below the threshold (default 10)", async () => {
    const { s, low, none, ok, custom } = await setup()
    const r = await api().get(`${P}/company/inventory/stock-levels?limit=50`).set("Authorization", s.owner.auth)
    expect(r.status).toBe(200)
    const by = new Map(r.body.data.map((i: { productId: string }) => [i.productId, i]))
    expect(by.get(String(low._id))).toMatchObject({ available: 5, threshold: 10, level: "low", suggestedReorder: 15 })
    expect(by.get(String(none._id))).toMatchObject({ available: 0, onHand: 0, level: "out", suggestedReorder: 20 })
    expect(by.get(String(ok._id))).toMatchObject({ available: 47, reserved: 3, pendingOrders: 3, openOrders: 1, level: "ok" })
    expect(by.get(String(custom._id))).toMatchObject({ available: 50, threshold: 100, level: "low" })
    expect(r.body.meta.summary).toMatchObject({ products: 4, low: 2, out: 1, pendingUnits: 3 })
    // Most urgent first, and the "needs attention" filter.
    expect(r.body.data[0].productId).toBe(String(none._id))
    const attention = await api().get(`${P}/company/inventory/stock-levels?level=attention`).set("Authorization", s.owner.auth)
    expect(attention.body.meta.total).toBe(3)
  })

  it("builds the daily report for every seller, notifies inventory staff, and exports it", async () => {
    const { s } = await setup()
    await dailyStockReports()
    const report = (await StockReport.findOne({ orgId: s.org._id }))!
    expect(report.counts).toMatchObject({ low: 2, out: 1 })
    expect(report.items.map((i) => i.name)[0]).toBe("No stock item")
    expect(await Notification.exists({ userId: s.owner.user._id, type: "inventory.alert", link: `/inventory/reports/${report._id}` })).toBeTruthy()
    // Regenerating the same day replaces (no duplicates); list + detail + CSV export work.
    expect((await api().post(`${P}/company/inventory/stock-reports/generate`).set("Authorization", s.owner.auth)).status).toBe(201)
    expect(await StockReport.countDocuments({ orgId: s.org._id })).toBe(1)
    const list = await api().get(`${P}/company/inventory/stock-reports`).set("Authorization", s.owner.auth)
    expect(list.body.data[0].items).toBeUndefined()
    const csv = await api().get(`${P}/company/inventory/stock-reports/${report._id}/export?format=csv`).set("Authorization", s.owner.auth)
    expect(csv.text.split("\n")[0]).toContain("Suggested reorder")
    expect(csv.text).toContain("No stock item")
    // Another seller can't read it.
    expect((await api().get(`${P}/company/inventory/stock-reports/${report._id}`).set("Authorization", (await makeSeller()).owner.auth)).status).toBe(404)
  })
})
