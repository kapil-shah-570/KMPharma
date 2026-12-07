import { oid } from "../../lib/mongo.js"
import { Product } from "../catalog/catalog.models.js"
import { notifyOrg } from "../notifications/notify.js"
import { SellerOrder } from "../orders/order.models.js"
import { Batch, StockReport } from "./inventory.models.js"

/** Products without their own threshold are flagged when sellable stock drops below this many units. */
export const DEFAULT_LOW_STOCK = 10

/** Sub-order statuses whose items are still waiting to leave the warehouse. */
const OPEN_ORDER = ["pending", "confirmed", "processing", "packed", "partially_fulfilled", "cancellation_requested"]
/** Products that are (or are about to be) on sale; drafts, rejected and archived listings are ignored. */
const TRACKED = ["active", "inactive", "pending_approval"]

export type StockLevelState = "ok" | "low" | "out"
export interface StockLevel {
  id: string; productId: string; name: string; sku: string; strength?: string
  onHand: number; reserved: number; quarantined: number; damaged: number; available: number
  pendingOrders: number; openOrders: number; threshold: number; level: StockLevelState; suggestedReorder: number
}

/**
 * Stock position of every tracked product of a seller, in 3 queries:
 *  - onHand / reserved / quarantined / damaged from non-expired, non-recalled batches
 *  - available = sellable units (available batches, not expired, minus reserved/quarantined/damaged)
 *  - pendingOrders = units in open orders that have not shipped yet
 * A product is "out" at 0 available and "low" below its threshold (product setting, else 10). Products with no
 * batches at all are included (they are the most urgent). Made-to-order and discontinued items are never flagged.
 */
export async function stockLevels(orgId: string): Promise<StockLevel[]> {
  const products = await Product.find({ orgId, status: { $in: TRACKED } }).select("name sku strength lowStockThreshold availability").sort({ name: 1 }).limit(5000).lean()
  if (!products.length) return []
  const ids = products.map((p) => p._id)
  const now = new Date()
  const [stock, pending] = await Promise.all([
    Batch.aggregate([
      { $match: { orgId: oid(orgId), productId: { $in: ids }, status: { $nin: ["recalled", "expired"] }, expiresAt: { $gt: now } } },
      { $group: {
        _id: "$productId",
        onHand: { $sum: "$quantity" }, reserved: { $sum: "$reserved" }, quarantined: { $sum: "$quarantined" }, damaged: { $sum: "$damaged" },
        available: { $sum: { $cond: [{ $eq: ["$status", "available"] }, { $max: [0, { $subtract: ["$quantity", { $add: ["$reserved", "$quarantined", "$damaged"] }] }] }, 0] } },
      } },
    ]),
    SellerOrder.aggregate([
      { $match: { sellerOrgId: oid(orgId), status: { $in: OPEN_ORDER }, "items.productId": { $in: ids } } },
      { $unwind: "$items" },
      { $match: { "items.productId": { $in: ids } } },
      { $group: { _id: "$items.productId", qty: { $sum: { $max: [0, { $subtract: [{ $add: ["$items.quantity", "$items.freeQty"] }, "$items.fulfilledQty"] }] } }, orders: { $addToSet: "$_id" } } },
    ]),
  ])
  const stockBy = new Map(stock.map((s: { _id: unknown }) => [String(s._id), s as unknown as { onHand: number; reserved: number; quarantined: number; damaged: number; available: number }]))
  const pendingBy = new Map(pending.map((p: { _id: unknown; qty: number; orders: unknown[] }) => [String(p._id), { qty: p.qty, orders: p.orders.length }]))
  return products.map((p) => {
    const s = stockBy.get(String(p._id)) ?? { onHand: 0, reserved: 0, quarantined: 0, damaged: 0, available: 0 }
    const pend = pendingBy.get(String(p._id)) ?? { qty: 0, orders: 0 }
    const threshold = p.lowStockThreshold && p.lowStockThreshold > 0 ? p.lowStockThreshold : DEFAULT_LOW_STOCK
    const flaggable = p.availability !== "made_to_order" && p.availability !== "discontinued"
    const level: StockLevelState = !flaggable ? "ok" : s.available <= 0 ? "out" : s.available < threshold ? "low" : "ok"
    // Enough to get back to twice the threshold, plus open-order demand not yet covered by reserved stock.
    const uncovered = Math.max(0, pend.qty - s.reserved)
    const suggestedReorder = level === "ok" ? 0 : Math.max(threshold * 2 - s.available, 0) + uncovered
    return { id: String(p._id), productId: String(p._id), name: p.name, sku: p.sku, strength: p.strength ?? undefined, onHand: s.onHand, reserved: s.reserved, quarantined: s.quarantined, damaged: s.damaged, available: s.available, pendingOrders: pend.qty, openOrders: pend.orders, threshold, level, suggestedReorder }
  })
}

/** Out of stock first, then lowest available. */
export const byUrgency = (a: StockLevel, b: StockLevel) => (a.level === b.level ? a.available - b.available : a.level === "out" ? -1 : b.level === "out" ? 1 : a.level === "low" ? -1 : 1)

/** Report date in Nepal time (the business day the report belongs to). */
export const reportDate = (d = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kathmandu" }).format(d)

/**
 * Builds (or rebuilds) today's reorder report for a seller: every product below its threshold, with open-order demand
 * and a suggested reorder quantity. Stored per day (history), and inventory staff are notified (in-app + email).
 */
export async function generateStockReport(orgId: string, trigger: "schedule" | "manual", by?: { id: string; name: string }) {
  const levels = await stockLevels(orgId)
  const items = levels.filter((l) => l.level !== "ok").sort(byUrgency)
  const counts = { products: levels.length, low: items.filter((i) => i.level === "low").length, out: items.filter((i) => i.level === "out").length, pendingUnits: items.reduce((a, i) => a + i.pendingOrders, 0), suggestedUnits: items.reduce((a, i) => a + i.suggestedReorder, 0) }
  const date = reportDate()
  const report = await StockReport.findOneAndUpdate(
    { orgId, date },
    { $set: { generatedAt: new Date(), trigger, generatedBy: by, counts, items: items.map(({ productId, name, sku, strength, onHand, reserved, available, pendingOrders, openOrders, threshold, level, suggestedReorder }) => ({ productId, name, sku, strength, onHand, reserved, available, pendingOrders, openOrders, threshold, level, suggestedReorder })) } },
    { upsert: true, new: true },
  )
  if (items.length) {
    const top = items.slice(0, 15).map((i) => `• ${i.name} (${i.sku}): ${i.available} available${i.pendingOrders ? `, ${i.pendingOrders} pending in orders` : ""}, reorder ~${i.suggestedReorder}`).join("\n")
    await notifyOrg(orgId, {
      event: "inventory.alert",
      title: `Daily stock report ${date}: ${counts.out} out of stock, ${counts.low} running low`,
      body: `${top}${items.length > 15 ? `\n…and ${items.length - 15} more` : ""}`,
      link: `/inventory/reports/${report._id}`,
    }, "inventory:read").catch(() => undefined)
  }
  return report
}
