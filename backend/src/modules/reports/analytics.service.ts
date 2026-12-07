import type { Types } from "mongoose"
import { toMajor } from "../../lib/money.js"
import { Product } from "../catalog/catalog.models.js"
import { Dispute, ReturnRequest } from "../commerce/models.js"
import { CreditAccount, CreditNote, Invoice, LedgerEntry, Payment, Refund, Settlement } from "../finance/finance.models.js"
import { Organization } from "../identity/models.js"
import { Batch } from "../inventory/inventory.models.js"
import { PurchaseOrder, SellerOrder } from "../orders/order.models.js"
import type { ReportParams } from "./reports.service.js"

const LIVE = { $nin: ["cancelled", "rejected", "pending_approval"] }
const M = (n?: number | null) => toMajor(n ?? 0) ?? 0
const chg = (cur: number, prev: number) => (prev ? Math.round(((cur - prev) / prev) * 1000) / 10 : null)
const prevRange = (p: ReportParams) => ({ $gte: new Date(+p.from - (+p.to - +p.from)), $lt: p.from })
const range = (p: ReportParams) => ({ $gte: p.from, $lte: p.to })
const month = (f: string) => ({ $dateToString: { format: "%Y-%m", date: `$${f}`, timezone: "Asia/Kathmandu" } })

async function sum(match: Record<string, unknown>, field = "total") {
  const [r] = await SellerOrder.aggregate([{ $match: match }, { $group: { _id: null, t: { $sum: `$${field}` }, n: { $sum: 1 } } }])
  return { t: r?.t ?? 0, n: r?.n ?? 0 }
}

/* ------------------------------- Buyer ------------------------------- */
export async function buyerOverview(orgId: Types.ObjectId, p: ReportParams, branchId?: string) {
  const base: Record<string, unknown> = { buyerOrgId: orgId, ...(branchId ? { "branch.id": branchId } : {}) }
  const [cur, prev, pending, delivered] = await Promise.all([
    sum({ ...base, status: LIVE, placedAt: range(p) }), sum({ ...base, status: LIVE, placedAt: prevRange(p) }),
    SellerOrder.countDocuments({ ...base, status: { $in: ["pending", "confirmed", "processing", "packed", "shipped", "partially_fulfilled"] } }),
    SellerOrder.countDocuments({ ...base, status: { $in: ["delivered", "completed"] }, placedAt: range(p) }),
  ])
  const inv = await Invoice.find({ buyerOrgId: orgId, status: { $in: ["issued", "partially_paid", "overdue"] } }).select("total paid credited dueAt").lean()
  const outstanding = inv.reduce((a, i) => a + i.total - i.paid - i.credited, 0)
  const overdue = inv.filter((i) => i.dueAt < new Date()).reduce((a, i) => a + i.total - i.paid - i.credited, 0)
  const credit = await CreditAccount.find({ buyerOrgId: orgId, status: "approved" }).lean()
  const limit = credit.reduce((a, c) => a + c.limit, 0)
  const used = credit.reduce((a, c) => a + c.used, 0)
  const pendingApprovals = await PurchaseOrder.countDocuments({ buyerOrgId: orgId, status: "pending_approval" })
  const monthly = await SellerOrder.aggregate([{ $match: { ...base, status: LIVE, placedAt: range(p) } }, { $group: { _id: month("placedAt"), amount: { $sum: "$total" } } }, { $sort: { _id: 1 } }])
  const bySupplier = await SellerOrder.aggregate([{ $match: { ...base, status: LIVE, placedAt: range(p) } }, { $group: { _id: "$sellerOrgId", supplier: { $first: "$seller.name" }, amount: { $sum: "$total" }, orders: { $sum: 1 } } }, { $sort: { amount: -1 } }, { $limit: 8 }])
  const frequent = await SellerOrder.aggregate([{ $match: { ...base, status: LIVE } }, { $sort: { placedAt: -1 } }, { $unwind: "$items" }, { $group: { _id: "$items.productId", name: { $first: "$items.product.name" }, slug: { $first: "$items.product.slug" }, times: { $sum: 1 }, qty: { $sum: "$items.quantity" }, last: { $first: "$items.unitPrice" } } }, { $sort: { times: -1 } }, { $limit: 10 }])
  const recent = await SellerOrder.find(base).sort({ placedAt: -1 }).limit(8).select("number seller total status placedAt").lean()
  const sellers = await Organization.find({ _id: { $in: bySupplier.map((s) => s._id) } }).lean()
  const sById = new Map(sellers.map((s) => [String(s._id), s]))
  return {
    kpis: {
      totalPurchases: { value: M(cur.t), change: chg(cur.t, prev.t) }, totalOrders: { value: cur.n, change: chg(cur.n, prev.n) },
      pendingOrders: { value: pending }, deliveredOrders: { value: delivered },
      outstandingInvoices: { value: M(outstanding), overdue: M(overdue) }, creditLimit: { value: M(limit) }, creditRemaining: { value: M(limit - used) }, pendingApprovals: { value: pendingApprovals },
    },
    monthlySpending: monthly.map((m) => ({ month: m._id, amount: M(m.amount) })),
    spendBySupplier: bySupplier.map((s) => ({ supplier: s.supplier, amount: M(s.amount) })),
    frequentProducts: frequent.map((f) => ({ productId: String(f._id), slug: f.slug, name: f.name, timesOrdered: f.times, totalQty: f.qty, lastUnitPrice: M(f.last) })),
    recentOrders: recent.map((o) => ({ id: String(o._id), number: o.number, supplierName: o.seller?.name ?? "", total: M(o.total), status: o.status, placedAt: o.placedAt })),
    favouriteSuppliers: bySupplier.slice(0, 5).map((s) => { const o = sById.get(String(s._id)); return { id: String(s._id), slug: o?.slug ?? "", name: s.supplier, type: o?.type, verified: o?.status === "verified", location: { city: o?.address?.city ?? "", province: o?.address?.province ?? "" }, orders: s.orders, spend: M(s.amount) } }),
  }
}

/* ------------------------------- Seller ------------------------------- */
export async function sellerOverview(orgId: Types.ObjectId, p: ReportParams) {
  const base = { sellerOrgId: orgId }
  const [products, active, pendingProducts, cur, prev, pendingO, completed, cancelled, delivered, prevDelivered] = await Promise.all([
    Product.countDocuments({ orgId, status: { $ne: "archived" } }), Product.countDocuments({ orgId, status: "active" }), Product.countDocuments({ orgId, status: "pending_approval" }),
    sum({ ...base, status: LIVE, placedAt: range(p) }), sum({ ...base, status: LIVE, placedAt: prevRange(p) }),
    SellerOrder.countDocuments({ ...base, status: "pending" }), SellerOrder.countDocuments({ ...base, status: { $in: ["delivered", "completed"] }, placedAt: range(p) }), SellerOrder.countDocuments({ ...base, status: { $in: ["cancelled", "rejected"] }, placedAt: range(p) }),
    sum({ ...base, status: { $in: ["delivered", "completed"] }, deliveredAt: range(p) }), sum({ ...base, status: { $in: ["delivered", "completed"] }, deliveredAt: prevRange(p) }),
  ])
  const [commission] = await LedgerEntry.aggregate([{ $match: { sellerOrgId: orgId, type: { $in: ["commission", "transaction_fee"] }, createdAt: range(p) } }, { $group: { _id: null, t: { $sum: "$amount" } } }])
  const inv = await Invoice.aggregate([{ $match: { sellerOrgId: orgId, status: { $in: ["issued", "partially_paid", "overdue"] } } }, { $group: { _id: null, t: { $sum: { $subtract: ["$total", { $add: ["$paid", "$credited"] }] } } } }])
  const customers = await SellerOrder.aggregate([{ $match: { ...base, status: LIVE } }, { $group: { _id: "$buyerOrgId", n: { $sum: 1 } } }])
  const lowStock = await Batch.aggregate([{ $match: { orgId, status: "available" } }, { $group: { _id: "$productId", free: { $sum: { $subtract: ["$quantity", { $add: ["$reserved", "$quarantined", "$damaged"] }] } } } }, { $lookup: { from: "products", localField: "_id", foreignField: "_id", as: "p" } }, { $unwind: "$p" }, { $match: { $expr: { $lte: ["$free", "$p.lowStockThreshold"] } } }, { $count: "n" }])
  const nearExpiry = await Batch.countDocuments({ orgId, status: "available", expiresAt: { $gt: new Date(), $lte: new Date(Date.now() + 90 * 864e5) } })
  const trend = await SellerOrder.aggregate([{ $match: { ...base, status: LIVE, placedAt: range(p) } }, { $group: { _id: { $dateToString: { format: "%Y-%m-%d", date: "$placedAt", timezone: "Asia/Kathmandu" } }, gross: { $sum: "$total" }, discount: { $sum: "$discount" }, tax: { $sum: "$tax" }, orders: { $sum: 1 } } }, { $sort: { _id: 1 } }])
  const best = await SellerOrder.aggregate([{ $match: { ...base, status: LIVE, placedAt: range(p) } }, { $unwind: "$items" }, { $group: { _id: "$items.productId", name: { $first: "$items.product.name" }, quantity: { $sum: "$items.quantity" }, revenue: { $sum: "$items.total" } } }, { $sort: { revenue: -1 } }, { $limit: 10 }])
  const byCat = await SellerOrder.aggregate([{ $match: { ...base, status: LIVE, placedAt: range(p) } }, { $unwind: "$items" }, { $group: { _id: "$items.product.categoryId", revenue: { $sum: "$items.total" } } }, { $lookup: { from: "categories", localField: "_id", foreignField: "_id", as: "c" } }, { $sort: { revenue: -1 } }, { $limit: 10 }])
  const byRegion = await SellerOrder.aggregate([{ $match: { ...base, status: LIVE, placedAt: range(p) } }, { $group: { _id: "$shippingAddress.province", revenue: { $sum: "$total" }, orders: { $sum: 1 } } }, { $sort: { revenue: -1 } }])
  const top = await SellerOrder.aggregate([{ $match: { ...base, status: LIVE, placedAt: range(p) } }, { $group: { _id: "$buyerOrgId", name: { $first: "$buyer.name" }, type: { $first: "$buyer.type" }, orders: { $sum: 1 }, revenue: { $sum: "$total" } } }, { $sort: { revenue: -1 } }, { $limit: 8 }])
  const [pays, refunds, stl, cns] = await Promise.all([
    Payment.find({ sellerOrderIds: { $in: await SellerOrder.find(base).sort({ placedAt: -1 }).limit(200).distinct("_id") } }).sort({ createdAt: -1 }).limit(5).lean(),
    Refund.find({ sellerOrgId: orgId }).sort({ createdAt: -1 }).limit(5).lean(), Settlement.find({ sellerOrgId: orgId }).sort({ createdAt: -1 }).limit(5).lean(), CreditNote.find({ sellerOrgId: orgId }).sort({ createdAt: -1 }).limit(5).lean(),
  ])
  const tx = [
    ...pays.map((x) => ({ id: String(x._id), type: "payment" as const, reference: x.reference, party: x.gateway, amount: M(x.amount), status: x.status, createdAt: x.createdAt })),
    ...refunds.map((x) => ({ id: String(x._id), type: "refund" as const, reference: x.reference, party: "Buyer", amount: -M(x.amount), status: x.status, createdAt: x.createdAt })),
    ...stl.map((x) => ({ id: String(x._id), type: "settlement" as const, reference: x.number, party: "KM Pharma", amount: M(x.netPayout), status: x.status, createdAt: x.createdAt })),
    ...cns.map((x) => ({ id: String(x._id), type: "credit_note" as const, reference: x.number, party: "Buyer", amount: -M(x.amount), status: x.status, createdAt: x.createdAt })),
  ].sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt)).slice(0, 10)
  const net = delivered.t + (commission?.t ?? 0)
  return {
    kpis: {
      totalProducts: { value: products }, activeProducts: { value: active }, pendingProductApprovals: { value: pendingProducts },
      totalOrders: { value: cur.n, change: chg(cur.n, prev.n) }, pendingOrders: { value: pendingO }, completedOrders: { value: completed }, cancelledOrders: { value: cancelled },
      totalSales: { value: M(delivered.t), change: chg(delivered.t, prevDelivered.t) }, grossOrderValue: { value: M(cur.t), change: chg(cur.t, prev.t) }, netRevenue: { value: M(net) },
      outstandingInvoices: { value: M(inv[0]?.t ?? 0) }, totalCustomers: { value: customers.length }, repeatCustomers: { value: customers.filter((c) => c.n > 1).length },
      lowStockProducts: { value: lowStock[0]?.n ?? 0 }, nearExpiryBatches: { value: nearExpiry },
    },
    salesTrend: trend.map((t) => ({ date: t._id, gross: M(t.gross), net: M(t.gross - t.tax), orders: t.orders })),
    bestSellers: best.map((b) => ({ productId: String(b._id), name: b.name, quantity: b.quantity, revenue: M(b.revenue) })),
    salesByCategory: byCat.map((c) => ({ category: c.c?.[0]?.name ?? "Uncategorized", revenue: M(c.revenue) })),
    salesByRegion: byRegion.map((r) => ({ region: r._id ?? "Unknown", revenue: M(r.revenue), orders: r.orders })),
    topBuyers: top.map((t) => ({ id: String(t._id), name: t.name, type: t.type, orders: t.orders, revenue: M(t.revenue) })),
    recentTransactions: tx,
  }
}

/* ------------------------------- Admin ------------------------------- */
export async function adminOverview(p: ReportParams) {
  const k = (value: number, change?: number | null) => ({ value, change })
  const orgCount = (q: Record<string, unknown>) => Organization.countDocuments(q)
  const [companies, verifiedC, pendingC, suspendedC, buyers, pharmacies, hospitals, products, pendingP, activeP, restrictedP] = await Promise.all([
    orgCount({ kind: "seller" }), orgCount({ kind: "seller", status: "verified" }), orgCount({ kind: "seller", status: { $in: ["pending", "documents_requested"] } }), orgCount({ kind: "seller", status: "suspended" }),
    orgCount({ kind: "buyer" }), orgCount({ kind: "buyer", status: "verified", type: "pharmacy" }), orgCount({ kind: "buyer", status: "verified", type: "hospital" }),
    Product.countDocuments({}), Product.countDocuments({ status: "pending_approval" }), Product.countDocuments({ status: "active" }), Product.countDocuments({ restricted: true }),
  ])
  const [cur, prev, completed, cancelled] = await Promise.all([sum({ status: LIVE, placedAt: range(p) }), sum({ status: LIVE, placedAt: prevRange(p) }), SellerOrder.countDocuments({ status: { $in: ["delivered", "completed"] }, placedAt: range(p) }), SellerOrder.countDocuments({ status: { $in: ["cancelled", "rejected"] }, placedAt: range(p) })])
  const rev = await LedgerEntry.aggregate([{ $match: { type: { $in: ["commission", "transaction_fee", "subscription_fee"] }, createdAt: range(p) } }, { $group: { _id: "$type", t: { $sum: "$amount" } } }])
  const r = (t: string) => -(rev.find((x) => x._id === t)?.t ?? 0)
  const [outstandingStl] = await Settlement.aggregate([{ $match: { status: { $in: ["pending_approval", "approved", "processing", "on_hold"] } } }, { $group: { _id: null, t: { $sum: "$netPayout" } } }])
  const [payTotal, payFailed, disputes, returns] = await Promise.all([Payment.countDocuments({ createdAt: range(p) }), Payment.countDocuments({ status: "failed", createdAt: range(p) }), Dispute.countDocuments({ status: { $in: ["open", "under_review", "escalated"] } }), ReturnRequest.countDocuments({ status: { $in: ["requested", "approved"] } })])
  const revenue = await LedgerEntry.aggregate([{ $match: { type: { $in: ["commission", "transaction_fee", "subscription_fee"] }, createdAt: range(p) } }, { $group: { _id: { m: month("createdAt"), t: "$type" }, t: { $sum: "$amount" } } }])
  const months = [...new Set(revenue.map((x) => x._id.m))].sort()
  const growth = await SellerOrder.aggregate([{ $match: { status: LIVE, placedAt: range(p) } }, { $group: { _id: month("placedAt"), orders: { $sum: 1 }, gmv: { $sum: "$total" } } }, { $sort: { _id: 1 } }])
  const participants = await Organization.aggregate([{ $match: { createdAt: range(p) } }, { $group: { _id: { m: month("createdAt"), k: "$kind" }, n: { $sum: 1 } } }])
  const pm = [...new Set(participants.map((x) => x._id.m))].sort()
  const cats = await Product.aggregate([{ $group: { _id: "$categoryId", products: { $sum: 1 } } }, { $lookup: { from: "categories", localField: "_id", foreignField: "_id", as: "c" } }, { $sort: { products: -1 } }, { $limit: 12 }])
  const catGmv = await SellerOrder.aggregate([{ $match: { status: LIVE, placedAt: range(p) } }, { $unwind: "$items" }, { $group: { _id: "$items.product.categoryId", gmv: { $sum: "$items.total" } } }])
  const gmvByCat = new Map(catGmv.map((c) => [String(c._id), c.gmv]))
  const geo = await Organization.aggregate([{ $group: { _id: { p: "$address.province", k: "$kind" }, n: { $sum: 1 } } }])
  const geoGmv = await SellerOrder.aggregate([{ $match: { status: LIVE, placedAt: range(p) } }, { $group: { _id: "$shippingAddress.province", gmv: { $sum: "$total" } } }])
  const provinces = [...new Set(geo.map((g) => g._id.p).filter(Boolean))]
  const tx = await Payment.aggregate([{ $match: { createdAt: range(p) } }, { $group: { _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } }, success: { $sum: { $cond: [{ $eq: ["$status", "success"] }, 1, 0] } }, failed: { $sum: { $cond: [{ $eq: ["$status", "failed"] }, 1, 0] } }, volume: { $sum: { $cond: [{ $eq: ["$status", "success"] }, "$amount", 0] } } } }, { $sort: { _id: 1 } }])
  return {
    kpis: {
      companies: k(companies), verifiedCompanies: k(verifiedC), pendingCompanies: k(pendingC), suspendedCompanies: k(suspendedC),
      buyers: k(buyers), verifiedPharmacies: k(pharmacies), verifiedHospitals: k(hospitals),
      products: k(products), pendingProducts: k(pendingP), activeProducts: k(activeP), restrictedProducts: k(restrictedP),
      orders: k(cur.n, chg(cur.n, prev.n)), completedOrders: k(completed), cancelledOrders: k(cancelled),
      gmv: k(M(cur.t), chg(cur.t, prev.t)), platformRevenue: k(M(r("commission") + r("transaction_fee") + r("subscription_fee"))), commissionRevenue: k(M(r("commission"))), outstandingSettlements: k(M(outstandingStl?.t ?? 0)),
      paymentTransactions: k(payTotal), failedPayments: k(payFailed), openDisputes: k(disputes), pendingReturns: k(returns),
    },
    revenue: months.map((m) => { const g = (t: string) => -(revenue.find((x) => x._id.m === m && x._id.t === t)?.t ?? 0); return { month: m, commission: M(g("commission")), fees: M(g("transaction_fee")), subscriptions: M(g("subscription_fee")), platformRevenue: M(g("commission") + g("transaction_fee") + g("subscription_fee")) } }),
    orderGrowth: growth.map((g) => ({ month: g._id, orders: g.orders, gmv: M(g.gmv) })),
    participantGrowth: pm.map((m) => ({ month: m, sellers: participants.find((x) => x._id.m === m && x._id.k === "seller")?.n ?? 0, buyers: participants.find((x) => x._id.m === m && x._id.k === "buyer")?.n ?? 0 })),
    categoryDistribution: cats.map((c) => ({ category: c.c?.[0]?.name ?? "Uncategorized", products: c.products, gmv: M(gmvByCat.get(String(c._id)) ?? 0) })),
    geography: provinces.map((pr) => ({ province: pr, buyers: geo.find((g) => g._id.p === pr && g._id.k === "buyer")?.n ?? 0, sellers: geo.find((g) => g._id.p === pr && g._id.k === "seller")?.n ?? 0, gmv: M(geoGmv.find((g) => g._id === pr)?.gmv ?? 0) })),
    transactions: tx.map((t) => ({ date: t._id, success: t.success, failed: t.failed, volume: M(t.volume) })),
  }
}
