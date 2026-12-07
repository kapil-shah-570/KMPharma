import type { PipelineStage, Types } from "mongoose"
import { badRequest } from "../../lib/errors.js"
import { toMajor } from "../../lib/money.js"
import { oid } from "../../lib/mongo.js"
import { BuyerStockItem, BuyerStockMovement, Subscription } from "../commerce/models.js"
import { Invoice, LedgerEntry, Payment, Refund, Settlement } from "../finance/finance.models.js"
import { Batch, Movement } from "../inventory/inventory.models.js"
import { PurchaseOrder, SellerOrder } from "../orders/order.models.js"

export type Fmt = "money" | "number" | "percent" | "text" | "date"
export interface ReportResult {
  summary: { label: string; value: number; format: Fmt; change?: number }[]
  chart: { type: "line" | "bar" | "area"; xKey: string; series: { key: string; label: string; format: Fmt }[]; data: Record<string, string | number>[] }
  table: { columns: { key: string; label: string; format: Fmt; align?: "left" | "right" }[]; rows: Record<string, string | number | null>[] }
}
export interface ReportParams { from: Date; to: Date; groupBy?: "day" | "week" | "month"; orgId?: Types.ObjectId }

const LIVE = { $nin: ["cancelled", "rejected", "pending_approval"] }
const fmtFor = (g: string) => (g === "day" ? "%Y-%m-%d" : g === "week" ? "%G-W%V" : "%Y-%m")
const M = (n: number | null | undefined) => toMajor(n ?? 0) ?? 0
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : 0)
const col = (key: string, label: string, format: Fmt = "text") => ({ key, label, format, align: (format === "text" || format === "date" ? "left" : "right") as "left" | "right" })

/** Period-over-period change for summary tiles. */
async function prevTotal(match: Record<string, unknown>, field: string, p: ReportParams, dateField = "placedAt", model: typeof SellerOrder = SellerOrder) {
  const span = +p.to - +p.from
  const [r] = await model.aggregate([{ $match: { ...match, [dateField]: { $gte: new Date(+p.from - span), $lt: p.from } } }, { $group: { _id: null, t: { $sum: `$${field}` } } }])
  return r?.t ?? 0
}
const change = (cur: number, prev: number) => (prev ? Math.round(((cur - prev) / prev) * 1000) / 10 : undefined)

async function timeSeries(match: Record<string, unknown>, p: ReportParams, label: string, dateField = "placedAt"): Promise<ReportResult> {
  const g = p.groupBy ?? "month"
  const rows = await SellerOrder.aggregate([
    { $match: { ...match, [dateField]: { $gte: p.from, $lte: p.to } } },
    { $group: { _id: { $dateToString: { format: fmtFor(g), date: `$${dateField}`, timezone: "Asia/Kathmandu" } }, value: { $sum: "$total" }, orders: { $sum: 1 }, discount: { $sum: "$discount" } } },
    { $sort: { _id: 1 } },
  ])
  const total = rows.reduce((a, r) => a + r.value, 0)
  const orders = rows.reduce((a, r) => a + r.orders, 0)
  const prev = await prevTotal(match, "total", p, dateField)
  return {
    summary: [{ label, value: M(total), format: "money", change: change(total, prev) }, { label: "Orders", value: orders, format: "number" }, { label: "Average order value", value: M(orders ? Math.round(total / orders) : 0), format: "money" }, { label: "Discounts", value: M(rows.reduce((a, r) => a + r.discount, 0)), format: "money" }],
    chart: { type: "area", xKey: "period", series: [{ key: "value", label, format: "money" }, { key: "orders", label: "Orders", format: "number" }], data: rows.map((r) => ({ period: r._id, value: M(r.value), orders: r.orders })) },
    table: { columns: [col("period", "Period"), col("orders", "Orders", "number"), col("value", label, "money"), col("aov", "Avg. order", "money"), col("discount", "Discounts", "money")], rows: rows.map((r) => ({ period: r._id, orders: r.orders, value: M(r.value), aov: M(Math.round(r.value / r.orders)), discount: M(r.discount) })) },
  }
}

async function groupedSales(match: Record<string, unknown>, p: ReportParams, groupKey: string, labelKey: string, title: string, unwind = false): Promise<ReportResult> {
  const pipe: PipelineStage[] = [{ $match: { ...match, placedAt: { $gte: p.from, $lte: p.to } } }]
  if (unwind) pipe.push({ $unwind: "$items" })
  pipe.push(
    { $group: { _id: `$${groupKey}`, name: { $first: `$${labelKey}` }, value: { $sum: unwind ? "$items.total" : "$total" }, units: { $sum: unwind ? "$items.quantity" : 1 }, discount: { $sum: unwind ? "$items.discount" : "$discount" }, orders: { $addToSet: "$_id" } } },
    { $sort: { value: -1 } }, { $limit: 200 },
  )
  const rows = await SellerOrder.aggregate(pipe)
  const total = rows.reduce((a, r) => a + r.value, 0)
  return {
    summary: [{ label: `Total ${title.toLowerCase()}`, value: M(total), format: "money" }, { label: "Entries", value: rows.length, format: "number" }, { label: "Top share", value: pct(rows[0]?.value ?? 0, total), format: "percent" }],
    chart: { type: "bar", xKey: "name", series: [{ key: "value", label: title, format: "money" }], data: rows.slice(0, 15).map((r) => ({ name: r.name ?? "Unknown", value: M(r.value) })) },
    table: { columns: [col("name", "Name"), col("orders", "Orders", "number"), col("units", unwind ? "Units" : "Orders", "number"), col("value", title, "money"), col("discount", "Discounts", "money"), col("share", "Share", "percent")], rows: rows.map((r) => ({ name: r.name ?? "Unknown", orders: r.orders.length, units: r.units, value: M(r.value), discount: M(r.discount), share: pct(r.value, total) })) },
  }
}

async function aging(match: Record<string, unknown>, title: string): Promise<ReportResult> {
  const now = Date.now()
  const inv = await Invoice.find({ ...match, status: { $in: ["issued", "partially_paid", "overdue"] } }).lean()
  const buckets = { current: 0, "1-30": 0, "31-60": 0, "61-90": 0, "90+": 0 } as Record<string, number>
  const rows = inv.map((i) => {
    const bal = i.total - i.paid - i.credited
    const days = Math.floor((now - +i.dueAt) / 864e5)
    const b = days <= 0 ? "current" : days <= 30 ? "1-30" : days <= 60 ? "31-60" : days <= 90 ? "61-90" : "90+"
    buckets[b] += bal
    return { number: i.number, order: i.orderNumber ?? "", dueAt: i.dueAt.toISOString().slice(0, 10), daysOverdue: Math.max(0, days), bucket: b, balance: M(bal) }
  })
  const total = Object.values(buckets).reduce((a, b) => a + b, 0)
  return {
    summary: [{ label: title, value: M(total), format: "money" }, { label: "Overdue", value: M(total - buckets.current), format: "money" }, { label: "Open invoices", value: rows.length, format: "number" }],
    chart: { type: "bar", xKey: "bucket", series: [{ key: "value", label: "Balance", format: "money" }], data: Object.entries(buckets).map(([bucket, v]) => ({ bucket, value: M(v) })) },
    table: { columns: [col("number", "Invoice"), col("order", "Order"), col("dueAt", "Due", "date"), col("daysOverdue", "Days overdue", "number"), col("bucket", "Bucket"), col("balance", "Balance", "money")], rows: rows.sort((a, b) => b.daysOverdue - a.daysOverdue) },
  }
}

async function fulfilment(match: Record<string, unknown>, p: ReportParams, groupKey: string, labelKey: string): Promise<ReportResult> {
  const rows = await SellerOrder.aggregate([
    { $match: { ...match, placedAt: { $gte: p.from, $lte: p.to } } },
    { $group: { _id: `$${groupKey}`, name: { $first: `$${labelKey}` }, orders: { $sum: 1 }, delivered: { $sum: { $cond: [{ $in: ["$status", ["delivered", "completed"]] }, 1, 0] } }, cancelled: { $sum: { $cond: [{ $in: ["$status", ["cancelled", "rejected"]] }, 1, 0] } }, leadMs: { $avg: { $cond: [{ $ifNull: ["$deliveredAt", false] }, { $subtract: ["$deliveredAt", "$placedAt"] }, null] } } } },
    { $sort: { orders: -1 } }, { $limit: 200 },
  ])
  const t = rows.reduce((a, r) => ({ o: a.o + r.orders, d: a.d + r.delivered, c: a.c + r.cancelled }), { o: 0, d: 0, c: 0 })
  return {
    summary: [{ label: "Fill rate", value: pct(t.d, t.o), format: "percent" }, { label: "Cancellation rate", value: pct(t.c, t.o), format: "percent" }, { label: "Orders", value: t.o, format: "number" }],
    chart: { type: "bar", xKey: "name", series: [{ key: "fillRate", label: "Fill rate", format: "percent" }], data: rows.slice(0, 15).map((r) => ({ name: r.name ?? "Unknown", fillRate: pct(r.delivered, r.orders) })) },
    table: { columns: [col("name", "Name"), col("orders", "Orders", "number"), col("delivered", "Delivered", "number"), col("cancelled", "Cancelled", "number"), col("fillRate", "Fill rate", "percent"), col("leadDays", "Avg. lead time (days)", "number")], rows: rows.map((r) => ({ name: r.name ?? "Unknown", orders: r.orders, delivered: r.delivered, cancelled: r.cancelled, fillRate: pct(r.delivered, r.orders), leadDays: r.leadMs ? Math.round((r.leadMs / 864e5) * 10) / 10 : null })) },
  }
}

async function ledgerByType(match: Record<string, unknown>, p: ReportParams, types: string[], title: string, sign = -1): Promise<ReportResult> {
  const g = p.groupBy ?? "month"
  const rows = await LedgerEntry.aggregate([{ $match: { ...match, type: { $in: types }, createdAt: { $gte: p.from, $lte: p.to } } }, { $group: { _id: { $dateToString: { format: fmtFor(g), date: "$createdAt", timezone: "Asia/Kathmandu" } }, value: { $sum: "$amount" }, count: { $sum: 1 } } }, { $sort: { _id: 1 } }])
  const total = rows.reduce((a, r) => a + r.value * sign, 0)
  return {
    summary: [{ label: title, value: M(total), format: "money" }, { label: "Entries", value: rows.reduce((a, r) => a + r.count, 0), format: "number" }],
    chart: { type: "line", xKey: "period", series: [{ key: "value", label: title, format: "money" }], data: rows.map((r) => ({ period: r._id, value: M(r.value * sign) })) },
    table: { columns: [col("period", "Period"), col("count", "Entries", "number"), col("value", title, "money")], rows: rows.map((r) => ({ period: r._id, count: r.count, value: M(r.value * sign) })) },
  }
}

/* ------------------------------- Registries ------------------------------- */
type Builder = (p: ReportParams) => Promise<ReportResult>

export const BUYER_REPORTS: Record<string, Builder> = {
  "spend-summary": (p) => timeSeries({ buyerOrgId: p.orgId, status: LIVE }, p, "Spend"),
  "spend-by-supplier": (p) => groupedSales({ buyerOrgId: p.orgId, status: LIVE }, p, "sellerOrgId", "seller.name", "Spend"),
  "spend-by-branch": (p) => groupedSales({ buyerOrgId: p.orgId, status: LIVE }, p, "branch.id", "branch.name", "Spend"),
  "spend-by-category": (p) => groupedSales({ buyerOrgId: p.orgId, status: LIVE }, p, "items.product.categoryId", "items.product.categoryId", "Spend", true),
  "product-purchases": (p) => groupedSales({ buyerOrgId: p.orgId, status: LIVE }, p, "items.productId", "items.product.name", "Spend", true),
  savings: async (p) => {
    const rows = await SellerOrder.aggregate([{ $match: { buyerOrgId: p.orgId, status: LIVE, placedAt: { $gte: p.from, $lte: p.to } } }, { $unwind: "$items" }, { $group: { _id: "$items.priceSource", base: { $sum: { $multiply: ["$items.unitBasePrice", "$items.quantity"] } }, paid: { $sum: "$items.lineSubtotal" }, discount: { $sum: "$items.discount" } } }])
    const saved = rows.reduce((a, r) => a + (r.base - r.paid) + r.discount, 0)
    return { summary: [{ label: "Total savings", value: M(saved), format: "money" }], chart: { type: "bar", xKey: "source", series: [{ key: "saved", label: "Saved", format: "money" }], data: rows.map((r) => ({ source: r._id ?? "standard", saved: M(r.base - r.paid + r.discount) })) }, table: { columns: [col("source", "Price source"), col("base", "At base price", "money"), col("paid", "Paid", "money"), col("saved", "Saved", "money")], rows: rows.map((r) => ({ source: r._id ?? "standard", base: M(r.base), paid: M(r.paid - r.discount), saved: M(r.base - r.paid + r.discount) })) } }
  },
  fulfilment: (p) => fulfilment({ buyerOrgId: p.orgId }, p, "sellerOrgId", "seller.name"),
  payables: (p) => aging({ buyerOrgId: p.orgId }, "Outstanding payables"),
  "inventory-expiry": async (p) => {
    const now = new Date()
    const items = await BuyerStockItem.find({ orgId: p.orgId, quantity: { $gt: 0 } }).sort({ expiresAt: 1 }).limit(500).lean()
    const writeoffs = await BuyerStockMovement.aggregate([{ $match: { orgId: p.orgId, type: "expired_writeoff", createdAt: { $gte: p.from, $lte: p.to } } }, { $group: { _id: null, q: { $sum: "$quantity" } } }])
    const value = items.reduce((a, i) => a + i.quantity * (i.unitCost ?? 0), 0)
    return { summary: [{ label: "Stock value", value: M(value), format: "money" }, { label: "Expiring in 90 days", value: items.filter((i) => i.expiresAt && +i.expiresAt - +now < 90 * 864e5 && i.expiresAt > now).length, format: "number" }, { label: "Units written off", value: Math.abs(writeoffs[0]?.q ?? 0), format: "number" }], chart: { type: "bar", xKey: "product", series: [{ key: "quantity", label: "Units", format: "number" }], data: items.slice(0, 15).map((i) => ({ product: i.productName, quantity: i.quantity })) }, table: { columns: [col("product", "Product"), col("batch", "Batch"), col("expiresAt", "Expiry", "date"), col("quantity", "Qty", "number"), col("value", "Value", "money")], rows: items.map((i) => ({ product: i.productName, batch: i.batchNumber, expiresAt: i.expiresAt?.toISOString().slice(0, 10) ?? null, quantity: i.quantity, value: M(i.quantity * (i.unitCost ?? 0)) })) } }
  },
  approvals: async (p) => {
    const pos = await PurchaseOrder.find({ buyerOrgId: p.orgId, createdAt: { $gte: p.from, $lte: p.to }, "approvals.0": { $exists: true } }).lean()
    const rows = pos.map((x) => { const last = x.approvals.filter((a) => a.decidedAt).at(-1); return { number: x.number, status: x.status, levels: x.approvals.length, hours: last?.decidedAt ? Math.round(((+last.decidedAt - +x.createdAt) / 36e5) * 10) / 10 : null } })
    const done = rows.filter((r) => r.hours != null)
    return { summary: [{ label: "Avg. approval time (h)", value: done.length ? Math.round((done.reduce((a, r) => a + (r.hours ?? 0), 0) / done.length) * 10) / 10 : 0, format: "number" }, { label: "Pending", value: rows.filter((r) => r.status === "pending_approval").length, format: "number" }], chart: { type: "bar", xKey: "number", series: [{ key: "hours", label: "Hours", format: "number" }], data: done.slice(0, 20).map((r) => ({ number: r.number, hours: r.hours ?? 0 })) }, table: { columns: [col("number", "PO"), col("status", "Status"), col("levels", "Levels", "number"), col("hours", "Hours to decision", "number")], rows } }
  },
}

export const SELLER_REPORTS: Record<string, Builder> = {
  "monthly-sales": (p) => timeSeries({ sellerOrgId: p.orgId, status: LIVE }, { ...p, groupBy: "month" }, "Sales"),
  "revenue-trends": (p) => timeSeries({ sellerOrgId: p.orgId, status: { $in: ["delivered", "completed"] } }, p, "Delivered revenue", "deliveredAt"),
  "product-performance": (p) => groupedSales({ sellerOrgId: p.orgId, status: LIVE }, p, "items.productId", "items.product.name", "Sales", true),
  "customer-performance": (p) => groupedSales({ sellerOrgId: p.orgId, status: LIVE }, p, "buyerOrgId", "buyer.name", "Sales"),
  "regional-sales": (p) => groupedSales({ sellerOrgId: p.orgId, status: LIVE }, p, "shippingAddress.province", "shippingAddress.province", "Sales"),
  "discount-performance": (p) => groupedSales({ sellerOrgId: p.orgId, status: LIVE, discount: { $gt: 0 } }, p, "items.promotionId", "items.discounts.label", "Discounted sales", true),
  "order-fulfilment": (p) => fulfilment({ sellerOrgId: p.orgId }, p, "buyerOrgId", "buyer.name"),
  "outstanding-payments": (p) => aging({ sellerOrgId: p.orgId }, "Receivables"),
  "inventory-turnover": async (p) => {
    const out = await Movement.aggregate([{ $match: { orgId: p.orgId, type: "sale_allocation", createdAt: { $gte: p.from, $lte: p.to } } }, { $group: { _id: "$productId", sold: { $sum: { $abs: "$quantity" } } } }])
    const stock = await Batch.aggregate([{ $match: { orgId: p.orgId } }, { $group: { _id: "$productId", onHand: { $sum: "$quantity" } } }])
    const { Product } = await import("../catalog/catalog.models.js")
    const names = new Map((await Product.find({ orgId: p.orgId }).select("name").lean()).map((x) => [String(x._id), x.name]))
    const soldBy = new Map(out.map((o) => [String(o._id), o.sold]))
    const rows = stock.map((s) => { const sold = soldBy.get(String(s._id)) ?? 0; return { product: names.get(String(s._id)) ?? "Unknown", onHand: s.onHand, sold, turnover: s.onHand ? Math.round((sold / s.onHand) * 100) / 100 : 0 } }).sort((a, b) => b.turnover - a.turnover)
    return { summary: [{ label: "Units sold", value: rows.reduce((a, r) => a + r.sold, 0), format: "number" }, { label: "Units on hand", value: rows.reduce((a, r) => a + r.onHand, 0), format: "number" }], chart: { type: "bar", xKey: "product", series: [{ key: "turnover", label: "Turnover", format: "number" }], data: rows.slice(0, 15) }, table: { columns: [col("product", "Product"), col("onHand", "On hand", "number"), col("sold", "Sold", "number"), col("turnover", "Turnover", "number")], rows } }
  },
  "expiry-losses": async (p) => {
    const rows = await Movement.aggregate([{ $match: { orgId: p.orgId, type: { $in: ["damage", "expiry_writeoff", "adjustment"] }, quantity: { $lt: 0 }, createdAt: { $gte: p.from, $lte: p.to } } }, { $group: { _id: "$type", units: { $sum: { $abs: "$quantity" } }, count: { $sum: 1 } } }])
    const expiring = await Batch.find({ orgId: p.orgId, status: "available", expiresAt: { $gt: new Date(), $lte: new Date(Date.now() + 180 * 864e5) } }).select("batchNumber expiresAt quantity reserved").sort({ expiresAt: 1 }).limit(200).lean()
    return { summary: [{ label: "Units lost", value: rows.reduce((a, r) => a + r.units, 0), format: "number" }, { label: "Batches expiring ≤180d", value: expiring.length, format: "number" }], chart: { type: "bar", xKey: "type", series: [{ key: "units", label: "Units", format: "number" }], data: rows.map((r) => ({ type: r._id, units: r.units })) }, table: { columns: [col("batch", "Batch"), col("expiresAt", "Expiry", "date"), col("quantity", "On hand", "number"), col("free", "Unreserved", "number")], rows: expiring.map((b) => ({ batch: b.batchNumber, expiresAt: b.expiresAt.toISOString().slice(0, 10), quantity: b.quantity, free: b.quantity - b.reserved })) } }
  },
}

export const ADMIN_REPORTS: Record<string, Builder> = {
  gmv: (p) => timeSeries({ status: LIVE }, p, "GMV"),
  "net-revenue": (p) => ledgerByType({}, p, ["commission", "transaction_fee", "subscription_fee"], "Platform revenue"),
  commission: (p) => ledgerByType({}, p, ["commission"], "Commission"),
  "gateway-fees": (p) => ledgerByType({}, p, ["transaction_fee"], "Transaction fees"),
  refunds: async (p) => {
    const rows = await Refund.aggregate([{ $match: { createdAt: { $gte: p.from, $lte: p.to } } }, { $group: { _id: { source: "$source", status: "$status" }, amount: { $sum: "$amount" }, count: { $sum: 1 } } }])
    return { summary: [{ label: "Refunded", value: M(rows.filter((r) => r._id.status === "completed").reduce((a, r) => a + r.amount, 0)), format: "money" }, { label: "Pending", value: M(rows.filter((r) => ["requested", "approved", "processing"].includes(r._id.status)).reduce((a, r) => a + r.amount, 0)), format: "money" }], chart: { type: "bar", xKey: "source", series: [{ key: "amount", label: "Amount", format: "money" }], data: rows.map((r) => ({ source: `${r._id.source} (${r._id.status})`, amount: M(r.amount) })) }, table: { columns: [col("source", "Source"), col("status", "Status"), col("count", "Count", "number"), col("amount", "Amount", "money")], rows: rows.map((r) => ({ source: r._id.source, status: r._id.status, count: r.count, amount: M(r.amount) })) } }
  },
  settlements: async (p) => {
    const rows = await Settlement.find({ createdAt: { $gte: p.from, $lte: p.to } }).sort({ createdAt: -1 }).limit(500).lean()
    return { summary: [{ label: "Net payouts", value: M(rows.reduce((a, r) => a + r.netPayout, 0)), format: "money" }, { label: "Paid", value: rows.filter((r) => r.status === "paid").length, format: "number" }, { label: "Awaiting approval", value: rows.filter((r) => r.status === "pending_approval").length, format: "number" }], chart: { type: "bar", xKey: "status", series: [{ key: "count", label: "Settlements", format: "number" }], data: Object.entries(rows.reduce((a, r) => ({ ...a, [r.status]: (a[r.status] ?? 0) + 1 }), {} as Record<string, number>)).map(([status, count]) => ({ status, count })) }, table: { columns: [col("number", "Settlement"), col("status", "Status"), col("gross", "Gross", "money"), col("commission", "Commission", "money"), col("net", "Net payout", "money")], rows: rows.map((r) => ({ number: r.number, status: r.status, gross: M(r.gross), commission: M(r.commission), net: M(r.netPayout) })) } }
  },
  subscriptions: async () => {
    const rows = await Subscription.aggregate([{ $group: { _id: { plan: "$planName", status: "$status" }, count: { $sum: 1 } } }])
    return { summary: [{ label: "Active subscriptions", value: rows.filter((r) => r._id.status === "active").reduce((a, r) => a + r.count, 0), format: "number" }], chart: { type: "bar", xKey: "plan", series: [{ key: "count", label: "Subscriptions", format: "number" }], data: rows.map((r) => ({ plan: `${r._id.plan} (${r._id.status})`, count: r.count })) }, table: { columns: [col("plan", "Plan"), col("status", "Status"), col("count", "Count", "number")], rows: rows.map((r) => ({ plan: r._id.plan, status: r._id.status, count: r.count })) } }
  },
  tax: async (p) => {
    const rows = await SellerOrder.aggregate([{ $match: { status: LIVE, placedAt: { $gte: p.from, $lte: p.to } } }, { $group: { _id: { $dateToString: { format: "%Y-%m", date: "$placedAt" } }, vat: { $sum: "$tax" }, taxable: { $sum: { $subtract: ["$total", "$tax"] } } } }, { $sort: { _id: 1 } }])
    return { summary: [{ label: "VAT collected (sellers)", value: M(rows.reduce((a, r) => a + r.vat, 0)), format: "money" }], chart: { type: "bar", xKey: "period", series: [{ key: "vat", label: "VAT", format: "money" }], data: rows.map((r) => ({ period: r._id, vat: M(r.vat) })) }, table: { columns: [col("period", "Period"), col("taxable", "Taxable value", "money"), col("vat", "VAT", "money")], rows: rows.map((r) => ({ period: r._id, taxable: M(r.taxable), vat: M(r.vat) })) } }
  },
  reconciliation: async (p) => {
    const rows = await Payment.aggregate([{ $match: { createdAt: { $gte: p.from, $lte: p.to } } }, { $group: { _id: { gateway: "$gateway", status: "$status", reconciled: "$reconciled" }, amount: { $sum: "$amount" }, count: { $sum: 1 } } }])
    return { summary: [{ label: "Unreconciled successful payments", value: rows.filter((r) => r._id.status === "success" && !r._id.reconciled).reduce((a, r) => a + r.count, 0), format: "number" }], chart: { type: "bar", xKey: "gateway", series: [{ key: "amount", label: "Amount", format: "money" }], data: rows.map((r) => ({ gateway: `${r._id.gateway} ${r._id.status}`, amount: M(r.amount) })) }, table: { columns: [col("gateway", "Gateway"), col("status", "Status"), col("reconciled", "Reconciled"), col("count", "Count", "number"), col("amount", "Amount", "money")], rows: rows.map((r) => ({ gateway: r._id.gateway, status: r._id.status, reconciled: r._id.reconciled ? "yes" : "no", count: r.count, amount: M(r.amount) })) } }
  },
}

export function parseParams(q: Record<string, unknown>, orgId?: string): ReportParams {
  const to = typeof q.to === "string" ? new Date(`${q.to.slice(0, 10)}T23:59:59.999Z`) : new Date()
  const from = typeof q.from === "string" ? new Date(`${q.from.slice(0, 10)}T00:00:00.000Z`) : new Date(+to - 90 * 864e5)
  if (Number.isNaN(+from) || Number.isNaN(+to) || from > to) throw badRequest("Invalid date range")
  if (+to - +from > 3 * 366 * 864e5) throw badRequest("Date range is limited to 3 years")
  const groupBy = ["day", "week", "month"].includes(String(q.groupBy)) ? (q.groupBy as "day") : undefined
  return { from, to, groupBy, orgId: orgId ? oid(orgId) : undefined }
}
