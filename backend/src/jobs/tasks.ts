import { logger } from "../lib/logger.js"
import { withTransaction } from "../lib/mongo.js"
import { redis } from "../lib/redis.js"
import { appendAudit } from "../modules/audit/audit.model.js"
import { Product } from "../modules/catalog/catalog.models.js"
import { RFQ, Quotation } from "../modules/commerce/models.js"
import { activeRules } from "../modules/compliance/rules.model.js"
import { CreditAccount, Invoice, Payment } from "../modules/finance/finance.models.js"
import { reverify } from "../modules/finance/payments.service.js"
import { generateSettlements } from "../modules/finance/settlement.service.js"
import { License, Organization } from "../modules/identity/models.js"
import { Batch, StockReservation } from "../modules/inventory/inventory.models.js"
import { releaseReservations } from "../modules/inventory/stock.service.js"
import { notifyOrg } from "../modules/notifications/notify.js"
import { expireCheckout } from "../modules/orders/checkout.service.js"
import { CheckoutSession, Order, OrderEvent, SellerOrder } from "../modules/orders/order.models.js"
import { eligibilityFromLicenses } from "../modules/pricing/eligibility.js"
import { Promotion } from "../modules/pricing/pricing.models.js"
import { getSettings } from "../modules/settings/settings.model.js"
import { generateStockReport } from "../modules/inventory/stock-levels.service.js"

const SYSTEM = { id: "system", name: "Scheduler", type: "system" as const }

/** Single-run guard so overlapping schedules never double-process. */
async function once<T>(key: string, ttlSec: number, fn: () => Promise<T>) {
  if (!(await redis.set(`lock:${key}`, "1", "EX", ttlSec, "NX"))) return undefined
  try { return await fn() } finally { await redis.del(`lock:${key}`) }
}

/** Expired checkout holds release stock. Held reservations without a live checkout are released too. */
export const expireReservations = () => once("expire-reservations", 110, async () => {
  const now = new Date()
  const sessions = await CheckoutSession.find({ status: "open", reservedUntil: { $lt: now } }).select("_id").limit(500)
  for (const s of sessions) await expireCheckout(s._id)
  const orphans = await StockReservation.find({ status: "held", expiresAt: { $lt: now } }).limit(1000)
  for (const r of orphans) await withTransaction((s) => releaseReservations(r.checkoutId ? { checkoutId: r.checkoutId } : { sellerOrderId: r.sellerOrderId! }, s))
  // Approval holds that lapsed: cancel the waiting sub-orders so stock is not locked indefinitely.
  const lapsed = await StockReservation.distinct("sellerOrderId", { status: "committed", expiresAt: { $lt: now } })
  for (const id of lapsed) {
    const so = await SellerOrder.findOne({ _id: id, status: "pending_approval" })
    if (!so) continue
    await withTransaction(async (s) => {
      await releaseReservations({ sellerOrderId: so._id }, s)
      if (so.creditUsed) await CreditAccount.updateOne({ sellerOrgId: so.sellerOrgId, buyerOrgId: so.buyerOrgId, used: { $gte: so.total } }, { $inc: { used: -so.total } }, { session: s })
      so.status = "cancelled"
      await so.save({ session: s })
      await OrderEvent.create([{ sellerOrderId: so._id, orderId: so.orderId, status: "cancelled", note: "Approval window expired; stock released", actor: { name: "System", side: "system" } }], { session: s })
    })
  }
  return { sessions: sessions.length, orphans: orphans.length, lapsed: lapsed.length }
})

/** Online-payment orders that were never paid are cancelled after 60 minutes and stock is released. */
export const cancelUnpaidOrders = () => once("cancel-unpaid", 590, async () => {
  const cutoff = new Date(Date.now() - 60 * 60_000)
  // sweptAt: payments already handled are skipped; otherwise old failed payments would fill every batch forever and
  // newer unpaid orders would never be cancelled.
  const pays = await Payment.find({ type: "order_payment", gateway: { $in: ["esewa", "khalti", "connectips"] }, status: { $in: ["pending", "failed"] }, createdAt: { $lt: cutoff }, sweptAt: null }).sort({ createdAt: 1 }).limit(200)
  let cancelled = 0
  for (const p of pays) {
    // Last check with the gateway before cancelling: never cancel something that was actually paid.
    if (p.status === "pending" && (await reverify(p._id).catch(() => "pending")) === "success") continue
    for (const id of p.sellerOrderIds) {
      const so = await SellerOrder.findOne({ _id: id, status: "pending", paymentStatus: "unpaid" })
      if (!so) continue
      await withTransaction(async (s) => {
        await releaseReservations({ sellerOrderId: so._id }, s)
        so.status = "cancelled"
        await so.save({ session: s })
        await OrderEvent.create([{ sellerOrderId: so._id, orderId: so.orderId, status: "cancelled", note: "Payment not completed within 60 minutes", actor: { name: "System", side: "system" } }], { session: s })
      })
      cancelled++
      await notifyOrg(String(so.buyerOrgId), { event: "order.updated", title: `Order ${so.number} cancelled`, body: "Payment was not completed. Reserved stock has been released." }).catch(() => undefined)
    }
    if (p.status === "pending") await Payment.updateOne({ _id: p._id, status: "pending" }, { status: "failed", failureReason: "Payment window expired" })
    await Payment.updateOne({ _id: p._id }, { $set: { sweptAt: new Date() } })
    // The master order is cancelled only when every sub-order is (credit-paid sub-orders may still be live).
    const live = await SellerOrder.exists({ orderId: p.orderId, status: { $ne: "cancelled" } })
    if (!live) await Order.updateOne({ _id: p.orderId }, { status: "cancelled" })
  }
  return { cancelled }
})

export const reverifyPendingPayments = () => once("reverify", 290, async () => {
  const pays = await Payment.find({ status: "pending", gateway: { $in: ["esewa", "khalti"] }, createdAt: { $lt: new Date(Date.now() - 5 * 60_000), $gt: new Date(Date.now() - 2 * 864e5) } }).select("_id").limit(200)
  let settled = 0
  for (const p of pays) if ((await reverify(p._id).catch((e) => { logger.warn({ err: e }, "reverify failed"); return "pending" })) === "success") settled++
  return { checked: pays.length, settled }
})

/** License expiry: warn at configured days, then expire and recompute eligibility (and suspend if configured). */
export const licenseExpiry = () => once("license-expiry", 3000, async () => {
  const rules = await activeRules()
  const now = new Date()
  for (const d of rules.expiry.warnDays ?? [30, 7, 1]) {
    const start = new Date(+now + (d - 1) * 864e5), end = new Date(+now + d * 864e5)
    for (const l of await License.find({ status: "verified", expiresAt: { $gt: start, $lte: end } }).lean()) await notifyOrg(String(l.orgId), { event: "license.expiring", title: `${l.type} expires in ${d} day(s)`, body: `License ${l.number} expires on ${l.expiresAt?.toISOString().slice(0, 10)}. Upload a renewal to avoid interruption.`, critical: true }).catch(() => undefined)
  }
  const graceCut = new Date(+now - (rules.expiry.graceDays ?? 0) * 864e5)
  const expired = await License.find({ status: "verified", expiresAt: { $lte: graceCut } })
  const orgs = new Set<string>()
  for (const l of expired) { l.status = "expired"; await l.save(); orgs.add(String(l.orgId)) }
  for (const id of orgs) {
    const o = await Organization.findById(id)
    if (!o) continue
    const verified = await License.find({ orgId: o._id, status: "verified", expiresAt: { $gt: now } }).distinct("type")
    const missing = (rules.requiredLicenses[o.type] ?? []).filter((t) => !verified.includes(t))
    if (o.kind === "buyer") o.eligibility = eligibilityFromLicenses(o.type, verified, rules.requiredLicenses) as never
    if (missing.length && o.status === "verified") o.status = rules.expiry.autoSuspend ? "suspended" : "expired"
    await o.save()
    const { invalidateOrgPrincipals } = await import("../middleware/auth.js")
    await invalidateOrgPrincipals(id)
    await appendAudit({ actor: SYSTEM, action: "organization.license_expired", entity: { type: "organization", id, label: o.legalName }, changes: [{ field: "status", from: "verified", to: o.status }, { field: "missingLicenses", from: null, to: missing.join(", ") }] })
    await notifyOrg(id, { event: "compliance.notice", title: "License expired", body: missing.length ? `Purchasing/selling is restricted until you upload: ${missing.join(", ")}` : "A license expired; eligibility was updated.", critical: true }).catch(() => undefined)
  }
  return { expired: expired.length, orgs: orgs.size }
})

/** Batches past expiry are blocked from sale (status expired); near-expiry below shelf-life gets an alert. */
export const batchExpiry = () => once("batch-expiry", 3000, async () => {
  const now = new Date()
  const r = await Batch.updateMany({ status: { $in: ["available", "quarantined"] }, expiresAt: { $lte: now } }, { $set: { status: "expired" } })
  const held = await StockReservation.find({ status: { $in: ["held", "committed"] }, batchId: { $in: await Batch.distinct("_id", { status: "expired" }) } }).limit(1000)
  for (const res of held) {
    await withTransaction(async (s) => {
      const upd = await StockReservation.updateOne({ _id: res._id, status: res.status }, { status: "released" }, { session: s })
      if (upd.modifiedCount) await Batch.updateOne({ _id: res.batchId, reserved: { $gte: res.quantity } }, { $inc: { reserved: -res.quantity } }, { session: s })
      if (res.sellerOrderId) await OrderEvent.create([{ sellerOrderId: res.sellerOrderId, status: "processing", note: "An allocated batch expired; re-allocation required", actor: { name: "System", side: "system" } }], { session: s })
    })
  }
  return { expired: r.modifiedCount, releasedReservations: held.length }
})

/** Every morning: a reorder report per verified seller listing each item below its threshold (default 10). */
export const dailyStockReports = () => once("daily-stock-reports", 3000, async () => {
  const sellers = await Organization.find({ kind: "seller", status: { $in: ["verified", "expired"] } }).select("_id").lean()
  let reports = 0
  for (const s of sellers) {
    try { await generateStockReport(String(s._id), "schedule"); reports++ } catch (e) { logger.warn({ err: e, seller: String(s._id) }, "daily stock report failed") }
  }
  return { sellers: sellers.length, reports }
})

export const lowStockAlerts = () => once("low-stock", 3000, async () => {
  // Default threshold 10 when a product has none set (same rule as the stock-levels page and daily report).
  const low = await Batch.aggregate([{ $match: { status: "available", expiresAt: { $gt: new Date() } } }, { $group: { _id: "$productId", org: { $first: "$orgId" }, free: { $sum: { $subtract: ["$quantity", { $add: ["$reserved", "$quarantined", "$damaged"] }] } } } }, { $lookup: { from: "products", localField: "_id", foreignField: "_id", as: "p" } }, { $unwind: "$p" }, { $addFields: { threshold: { $cond: [{ $gt: ["$p.lowStockThreshold", 0] }, "$p.lowStockThreshold", 10] } } }, { $match: { "p.status": "active", "p.availability": { $nin: ["made_to_order", "discontinued"] }, $expr: { $lt: ["$free", "$threshold"] } } }])
  let sent = 0
  for (const l of low) {
    // Once per product per day.
    if (!(await redis.set(`alert:low:${l._id}`, "1", "EX", 86400, "NX"))) continue
    await notifyOrg(String(l.org), { event: "inventory.alert", title: `Low stock: ${l.p.name}`, body: `${Math.max(0, l.free)} units available (threshold ${l.threshold})`, link: `/inventory?productId=${l._id}` }, "inventory:read").catch(() => undefined)
    sent++
  }
  return { sent }
})

/** Delivered orders past the return window complete automatically. */
export const completeDeliveredOrders = () => once("complete-delivered", 3000, async () => {
  const days = (await getSettings()).policies?.returnWindowDays ?? 7
  const r = await SellerOrder.updateMany({ status: "delivered", deliveredAt: { $lt: new Date(Date.now() - days * 864e5) } }, { status: "completed" })
  return { completed: r.modifiedCount }
})

export const expireRfqs = () => once("expire-rfqs", 800, async () => {
  const now = new Date()
  const r = await RFQ.updateMany({ status: "open", closesAt: { $lt: now } }, { status: "closed" })
  const q = await Quotation.updateMany({ status: { $in: ["submitted", "countered", "revised"] }, validUntil: { $lt: now } }, { status: "expired" })
  return { rfqs: r.modifiedCount, quotations: q.modifiedCount }
})

export const expirePromotions = () => once("expire-promotions", 800, async () => {
  const now = new Date()
  const a = await Promotion.updateMany({ status: "scheduled", startsAt: { $lte: now }, endsAt: { $gt: now } }, { status: "active" })
  const e = await Promotion.updateMany({ status: { $in: ["active", "scheduled", "paused"] }, endsAt: { $lte: now } }, { status: "expired" })
  const used = await Promotion.updateMany({ status: "active", usageLimit: { $gt: 0 }, $expr: { $gte: ["$usedCount", "$usageLimit"] } }, { status: "expired" })
  // Seller suspended/regulated products never carry promotions.
  await Promotion.updateMany({ status: "active", productIds: { $in: await Product.distinct("_id", { prescriptionClass: { $in: ["controlled", "narcotic"] } }) } }, { status: "rejected", rejectionReason: "Promotions are not permitted on controlled/narcotic products" })
  return { activated: a.modifiedCount, expired: e.modifiedCount + used.modifiedCount }
})

export const overdueInvoices = () => once("overdue-invoices", 3000, async () => {
  const r = await Invoice.updateMany({ status: { $in: ["issued", "partially_paid"] }, dueAt: { $lt: new Date() } }, { status: "overdue" })
  return { overdue: r.modifiedCount }
})

export const scheduledSettlements = () => once("settlements", 3000, async () => ({ created: (await generateSettlements(new Date())).length }))
