import { Router } from "express"
import { z } from "zod"
import { byOrg, crud } from "../../lib/crud.js"
import { AppError, invalidState, notFound } from "../../lib/errors.js"
import { created, ok } from "../../lib/http.js"
import { oid, withTransaction } from "../../lib/mongo.js"
import { paginate } from "../../lib/query.js"
import { zAddress, zDate, zId, zMoney } from "../../lib/validators.js"
import { requirePermission, requireVerifiedOrg } from "../../middleware/auth.js"
import { actorOf, ctxOf, type Ctx } from "../../middleware/context.js"
import { validateBody } from "../../middleware/validate.js"
import { appendAudit } from "../audit/audit.model.js"
import { Product } from "../catalog/catalog.models.js"
import { BuyerStockItem, Recall } from "../commerce/models.js"
import { nextNumber } from "../common/counter.model.js"
import { notifyAdmins, notifyOrg } from "../notifications/notify.js"
import { OrderEvent, SellerOrder } from "../orders/order.models.js"
import { Shipment } from "../orders/shipment.model.js"
import { getSettings } from "../settings/settings.model.js"
import { Batch, Movement, StockReport, StockReservation, StockTransfer, Warehouse } from "./inventory.models.js"
import { byUrgency, generateStockReport, stockLevels } from "./stock-levels.service.js"
import { sendExport } from "../../lib/export.js"
import { adjustBatch } from "./stock.service.js"

const actor = (ctx: Ctx) => ({ id: ctx.userId, name: ctx.name })
const whScope = (ctx: Ctx) => (ctx.warehouseIds.length ? { warehouseId: { $in: ctx.warehouseIds.map(oid) } } : {})

async function batchDTOs(bs: InstanceType<typeof Batch>[]) {
  const [ps, ws] = await Promise.all([Product.find({ _id: { $in: bs.map((b) => b.productId) } }).select("name sku strength lowStockThreshold").lean(), Warehouse.find({ _id: { $in: bs.map((b) => b.warehouseId) } }).select("name").lean()])
  const pBy = new Map(ps.map((p) => [String(p._id), p]))
  const wBy = new Map(ws.map((w) => [String(w._id), w]))
  return bs.map((b) => {
    const j = b.toJSON({ virtuals: true }) as Record<string, unknown>
    const p = pBy.get(String(b.productId))
    return { ...j, available: (b as unknown as { available: number }).available, daysToExpiry: (b as unknown as { daysToExpiry: number }).daysToExpiry, product: { id: String(b.productId), name: p?.name, sku: p?.sku, strength: p?.strength }, warehouse: { id: String(b.warehouseId), name: wBy.get(String(b.warehouseId))?.name } }
  })
}

export const inventoryRouter = Router()

/* ------------------------------- Batches ------------------------------- */
inventoryRouter.get("/batches", requirePermission("inventory:read"), async (req, res) => {
  const ctx = ctxOf(req)
  const q = req.query as Record<string, string>
  const scope: Record<string, unknown> = { orgId: ctx.orgId, ...whScope(ctx) }
  if (q.expiring) scope.expiresAt = { $gt: new Date(), $lte: new Date(Date.now() + Number(q.expiring) * 864e5) }
  if (q.expired === "true") scope.expiresAt = { $lte: new Date() }
  const { items, meta } = await paginate(Batch, q, { search: ["batchNumber", "reference"], filters: { status: { path: "status" }, productId: { path: "productId", type: "id" }, warehouseId: { path: "warehouseId", type: "id" } }, sort: { expiresAt: "expiresAt", createdAt: "createdAt", quantity: "quantity" }, defaultSort: "expiresAt" }, scope)
  ok(res, await batchDTOs(items), meta)
})
inventoryRouter.get("/batches/:id", requirePermission("inventory:read"), async (req, res) => {
  const b = await Batch.findOne({ _id: String(req.params.id), orgId: ctxOf(req).orgId })
  if (!b) throw notFound("Batch")
  ok(res, (await batchDTOs([b]))[0])
})
const receiveSchema = z.object({ productId: zId, variantId: zId.optional(), warehouseId: zId, batchNumber: z.string().trim().min(1).max(60), manufacturedAt: zDate, expiresAt: zDate, quantity: z.number().int().min(1).max(10_000_000), costPrice: zMoney.optional(), reference: z.string().trim().max(120).optional(), quarantine: z.boolean().default(false) })
inventoryRouter.post("/batches", requirePermission("inventory:write"), requireVerifiedOrg, validateBody(receiveSchema), async (req, res) => {
  const ctx = ctxOf(req)
  const b = req.body as z.infer<typeof receiveSchema>
  if (b.expiresAt <= b.manufacturedAt) throw new AppError("VALIDATION_ERROR", "Expiry must be after manufacture date", [{ field: "expiresAt", message: "Invalid" }])
  if (b.manufacturedAt > new Date()) throw new AppError("VALIDATION_ERROR", "Manufacture date cannot be in the future", [{ field: "manufacturedAt", message: "Invalid" }])
  if (b.expiresAt <= new Date()) throw new AppError("VALIDATION_ERROR", "Cannot receive expired stock", [{ field: "expiresAt", message: "Expired" }])
  const [p, w] = await Promise.all([Product.findOne({ _id: b.productId, orgId: ctx.orgId }), Warehouse.findOne({ _id: b.warehouseId, orgId: ctx.orgId, status: "active" })])
  if (!p) throw notFound("Product")
  if (!w) throw notFound("Warehouse")
  if (ctx.warehouseIds.length && !ctx.warehouseIds.includes(b.warehouseId)) throw new AppError("FORBIDDEN", "Not your warehouse")
  if (["refrigerated", "frozen"].includes(p.storage?.condition ?? "") && !w.coldChain) throw new AppError("VALIDATION_ERROR", `${w.name} is not a cold-chain warehouse`)
  const batch = await withTransaction(async (s) => {
    const existing = await Batch.findOne({ orgId: ctx.orgId, productId: b.productId, warehouseId: b.warehouseId, batchNumber: b.batchNumber }).session(s)
    if (existing && (+existing.expiresAt !== +b.expiresAt)) throw new AppError("CONFLICT", "This batch number exists with a different expiry date")
    if (existing && existing.status === "recalled") throw invalidState("This batch is under recall")
    const doc = existing
      ? await Batch.findOneAndUpdate({ _id: existing._id }, { $inc: { quantity: b.quantity, ...(b.quarantine ? { quarantined: b.quantity } : {}) } }, { new: true, session: s })
      : (await Batch.create([{ ...b, orgId: ctx.orgId, quarantined: b.quarantine ? b.quantity : 0, status: b.quarantine ? "quarantined" : "available" }], { session: s }))[0]
    await Movement.create([{ orgId: ctx.orgId, type: "receipt", batchId: doc!._id, productId: b.productId, warehouseId: b.warehouseId, quantity: b.quantity, balanceAfter: doc!.quantity, reason: b.reference, performedBy: actor(ctx) }], { session: s })
    await appendAudit({ actor: actorOf(ctx), action: "stock.received", entity: { type: "batch", id: String(doc!._id), label: `${p.name} ${b.batchNumber}` }, changes: [{ field: "quantity", from: null, to: b.quantity }], ip: ctx.ip }, s)
    return doc!
  })
  created(res, (await batchDTOs([batch]))[0])
})
/** Forward/backward traceability: receipts, movements, orders and buyers that received this batch. */
inventoryRouter.get("/batches/:id/trace", requirePermission("inventory:read"), async (req, res) => {
  const ctx = ctxOf(req)
  const b = await Batch.findOne({ _id: String(req.params.id), orgId: ctx.orgId })
  if (!b) throw notFound("Batch")
  const [movements, shipments, reservations] = await Promise.all([
    Movement.find({ batchId: b._id }).sort({ createdAt: 1 }).limit(500).lean(),
    Shipment.find({ sellerOrgId: ctx.orgId, "items.batchId": b._id }).select("number buyer order items status createdAt").lean(),
    StockReservation.find({ batchId: b._id, status: { $in: ["held", "committed"] } }).lean(),
  ])
  ok(res, {
    batch: (await batchDTOs([b]))[0], movements,
    distribution: shipments.map((s) => ({ shipmentId: String(s._id), shipment: s.number, order: s.order?.number, buyer: s.buyer?.name, buyerId: String(s.buyer?.id), quantity: s.items.filter((i) => String(i.batchId) === String(b._id)).reduce((a, i) => a + (i.quantity ?? 0), 0), status: s.status, shippedAt: s.createdAt })),
    openReservations: reservations.map((r) => ({ id: String(r._id), quantity: r.quantity, status: r.status, sellerOrderId: r.sellerOrderId ? String(r.sellerOrderId) : undefined })),
  })
})

inventoryRouter.post("/adjustments", requirePermission("inventory:write"), validateBody(z.object({ batchId: zId, type: z.enum(["increase", "decrease", "damage", "quarantine", "release_quarantine", "return"]), quantity: z.number().int().min(1).max(10_000_000), reason: z.string().trim().min(3).max(500) })), async (req, res) => {
  const ctx = ctxOf(req)
  const b0 = await Batch.findOne({ _id: req.body.batchId, orgId: ctx.orgId, ...whScope(ctx) })
  if (!b0) throw notFound("Batch")
  // Releasing quarantine on an expired batch would make expired goods sellable-looking; disallow.
  if (req.body.type === "release_quarantine" && b0.expiresAt <= new Date()) throw invalidState("Expired stock cannot be released from quarantine")
  const b = await withTransaction(async (s) => {
    const r = await adjustBatch({ orgId: ctx.orgId!, batchId: req.body.batchId, type: req.body.type, quantity: req.body.quantity, reason: req.body.reason, actor: actor(ctx), session: s })
    await appendAudit({ actor: actorOf(ctx), action: `stock.${req.body.type}`, entity: { type: "batch", id: req.body.batchId, label: r.batchNumber }, reason: req.body.reason, changes: [{ field: "quantity", from: null, to: req.body.quantity }], ip: ctx.ip }, s)
    return r
  })
  ok(res, (await batchDTOs([b]))[0])
})

inventoryRouter.get("/movements", requirePermission("inventory:read"), async (req, res) => {
  const ctx = ctxOf(req)
  const { items, meta } = await paginate(Movement, req.query as Record<string, unknown>, { search: ["reason", "reference.number"], filters: { type: { path: "type" }, batchId: { path: "batchId", type: "id" }, productId: { path: "productId", type: "id" }, warehouseId: { path: "warehouseId", type: "id" } }, dateField: "createdAt" }, { orgId: ctx.orgId, ...whScope(ctx) })
  ok(res, items, meta)
})

inventoryRouter.get("/summary", requirePermission("inventory:read"), async (req, res) => {
  const orgId = oid(ctxOf(req).orgId!)
  const now = new Date()
  const [a] = await Batch.aggregate([{ $match: { orgId } }, { $group: { _id: null, skus: { $addToSet: "$productId" }, units: { $sum: "$quantity" }, reserved: { $sum: "$reserved" }, quarantined: { $sum: "$quarantined" }, damaged: { $sum: "$damaged" }, available: { $sum: { $cond: [{ $and: [{ $eq: ["$status", "available"] }, { $gt: ["$expiresAt", now] }] }, { $subtract: ["$quantity", { $add: ["$reserved", "$quarantined", "$damaged"] }] }, 0] } }, value: { $sum: { $multiply: ["$quantity", { $ifNull: ["$costPrice", 0] }] } }, nearExpiry: { $sum: { $cond: [{ $and: [{ $gt: ["$expiresAt", now] }, { $lte: ["$expiresAt", new Date(+now + 90 * 864e5)] }, { $gt: ["$quantity", 0] }] }, 1, 0] } }, expired: { $sum: { $cond: [{ $and: [{ $lte: ["$expiresAt", now] }, { $gt: ["$quantity", 0] }] }, 1, 0] } } } }])
  const alerts = await computeAlerts(ctxOf(req))
  ok(res, { totalSkus: a?.skus.length ?? 0, totalUnits: a?.units ?? 0, availableUnits: a?.available ?? 0, reservedUnits: a?.reserved ?? 0, quarantinedUnits: a?.quarantined ?? 0, damagedUnits: a?.damaged ?? 0, lowStock: alerts.filter((x) => x.type === "low_stock").length, nearExpiry: a?.nearExpiry ?? 0, expired: a?.expired ?? 0, stockValue: (a?.value ?? 0) / 100 })
})

/** Alerts are computed live from stock (no stale alert rows). */
async function computeAlerts(ctx: Ctx) {
  const orgId = oid(ctx.orgId!)
  const now = new Date()
  const settings = await getSettings()
  const shelfDays = (settings.policies?.minShelfLifeMonths ?? 6) * 30
  // Same rules as the stock-levels page and the daily report (default threshold 10; products with no stock included).
  const low = (await stockLevels(ctx.orgId!)).filter((l) => l.level !== "ok")
  const expiring = await Batch.find({ orgId, status: "available", quantity: { $gt: 0 }, expiresAt: { $gt: now, $lte: new Date(+now + shelfDays * 864e5) } }).limit(500).lean()
  const expired = await Batch.find({ orgId, quantity: { $gt: 0 }, expiresAt: { $lte: now }, status: { $ne: "recalled" } }).limit(500).lean()
  const names = new Map((await Product.find({ _id: { $in: [...expiring, ...expired].map((b) => b.productId) } }).select("name").lean()).map((p) => [String(p._id), p.name]))
  return [
    ...low.map((l) => ({ id: `low:${l.productId}`, type: "low_stock" as const, severity: l.level === "out" ? "high" : "medium", product: { id: l.productId, name: l.name }, message: `${l.name}: ${l.available} units available (threshold ${l.threshold})${l.pendingOrders ? `, ${l.pendingOrders} pending in orders` : ""}`, quantity: l.available })),
    ...expiring.map((b) => ({ id: `exp:${b._id}`, type: "near_expiry" as const, severity: +b.expiresAt - +now < 90 * 864e5 ? "high" : "medium", product: { id: String(b.productId), name: names.get(String(b.productId)) }, batch: { id: String(b._id), batchNumber: b.batchNumber, expiresAt: b.expiresAt }, message: `Batch ${b.batchNumber} expires ${b.expiresAt.toISOString().slice(0, 10)} (below minimum shelf life for sale)`, quantity: b.quantity })),
    ...expired.map((b) => ({ id: `expd:${b._id}`, type: "expired" as const, severity: "high", product: { id: String(b.productId), name: names.get(String(b.productId)) }, batch: { id: String(b._id), batchNumber: b.batchNumber, expiresAt: b.expiresAt }, message: `Batch ${b.batchNumber} has expired; quarantine or write off`, quantity: b.quantity })),
  ]
}
inventoryRouter.get("/alerts", requirePermission("inventory:read"), async (req, res) => {
  const type = req.query.type as string | undefined
  const all = (await computeAlerts(ctxOf(req))).filter((a) => !type || type === "all" || a.type === type)
  ok(res, all, { page: 1, limit: all.length, total: all.length, totalPages: 1 })
})

/* ------------------------------- Stock levels & daily reorder reports ------------------------------- */
/** Per-product stock position: on hand, reserved, pending in open orders, available, threshold, status, reorder. */
inventoryRouter.get("/stock-levels", requirePermission("inventory:read"), async (req, res) => {
  const q = req.query as Record<string, unknown>
  const all = await stockLevels(ctxOf(req).orgId!)
  const search = typeof q.search === "string" ? q.search.trim().toLowerCase().slice(0, 100) : ""
  const level = typeof q.level === "string" ? q.level : "all"
  let rows = all.filter((l) => (!search || l.name.toLowerCase().includes(search) || l.sku.toLowerCase().includes(search)) && (level === "all" || (level === "attention" ? l.level !== "ok" : l.level === level)))
  const sort = typeof q.sort === "string" ? q.sort : "urgency"
  const SORTS: Record<string, (a: (typeof rows)[number], b: (typeof rows)[number]) => number> = { urgency: byUrgency, available: (a, b) => a.available - b.available, "-available": (a, b) => b.available - a.available, "-pendingOrders": (a, b) => b.pendingOrders - a.pendingOrders, name: (a, b) => a.name.localeCompare(b.name) }
  rows = [...rows].sort(SORTS[sort] ?? byUrgency)
  const page = Math.max(1, Number(q.page) || 1), limit = Math.min(100, Math.max(1, Number(q.limit) || 20))
  const summary = { products: all.length, low: all.filter((l) => l.level === "low").length, out: all.filter((l) => l.level === "out").length, pendingUnits: all.reduce((a, l) => a + l.pendingOrders, 0) }
  // Standard paginated list; portfolio totals ride along in meta.summary.
  ok(res, rows.slice((page - 1) * limit, page * limit), { page, limit, total: rows.length, totalPages: Math.max(1, Math.ceil(rows.length / limit)), summary } as Parameters<typeof ok>[2])
})

inventoryRouter.get("/stock-reports", requirePermission("inventory:read"), async (req, res) => {
  const { items, meta } = await paginate(StockReport, req.query as Record<string, unknown>, { sort: { date: "date" }, defaultSort: "-date", dateField: "generatedAt" }, { orgId: ctxOf(req).orgId })
  ok(res, items.map((r) => { const j = r.toJSON() as Record<string, unknown>; delete j.items; return j }), meta)
})
/** Build (or rebuild) today's report now; the worker also builds one every morning at 7:00 Nepal time. */
inventoryRouter.post("/stock-reports/generate", requirePermission("inventory:write"), async (req, res) => {
  const ctx = ctxOf(req)
  created(res, await generateStockReport(ctx.orgId!, "manual", { id: ctx.userId, name: ctx.name }))
})
const ownReport = async (ctx: Ctx, id: string) => { const r = await StockReport.findOne({ _id: id, orgId: ctx.orgId }); if (!r) throw notFound("Stock report"); return r }
inventoryRouter.get("/stock-reports/:id", requirePermission("inventory:read"), async (req, res) => ok(res, await ownReport(ctxOf(req), String(req.params.id))))
inventoryRouter.get("/stock-reports/:id/export", requirePermission("inventory:read"), async (req, res) => {
  const r = await ownReport(ctxOf(req), String(req.params.id))
  type Row = (typeof r.items)[number]
  await sendExport<Row>(res, `reorder-report-${r.date}`, String(req.query.format ?? "csv"), r.items, [
    { header: "Product", value: (i) => i.name }, { header: "SKU", value: (i) => i.sku }, { header: "Strength", value: (i) => i.strength },
    { header: "Status", value: (i) => (i.level === "out" ? "Out of stock" : "Low") }, { header: "Available", value: (i) => i.available },
    { header: "On hand", value: (i) => i.onHand }, { header: "Reserved", value: (i) => i.reserved }, { header: "Pending in orders", value: (i) => i.pendingOrders },
    { header: "Open orders", value: (i) => i.openOrders }, { header: "Threshold", value: (i) => i.threshold }, { header: "Suggested reorder", value: (i) => i.suggestedReorder },
  ])
})

/* ------------------------------- Transfers ------------------------------- */
const tDTO = async (t: InstanceType<typeof StockTransfer>) => {
  const ws = await Warehouse.find({ _id: { $in: [t.fromWarehouseId, t.toWarehouseId] } }).select("name").lean()
  const n = new Map(ws.map((w) => [String(w._id), w.name]))
  return { ...(t.toJSON() as object), fromWarehouse: { id: String(t.fromWarehouseId), name: n.get(String(t.fromWarehouseId)) }, toWarehouse: { id: String(t.toWarehouseId), name: n.get(String(t.toWarehouseId)) } }
}
inventoryRouter.get("/transfers", requirePermission("inventory:read"), async (req, res) => {
  const { items, meta } = await paginate(StockTransfer, req.query as Record<string, unknown>, { search: ["number"], filters: { status: { path: "status" } }, dateField: "createdAt" }, { orgId: ctxOf(req).orgId })
  // One warehouse query for the whole page (not one per transfer).
  const ws = await Warehouse.find({ _id: { $in: items.flatMap((t) => [t.fromWarehouseId, t.toWarehouseId]) } }).select("name").lean()
  const n = new Map(ws.map((w) => [String(w._id), w.name]))
  ok(res, items.map((t) => ({ ...(t.toJSON() as object), fromWarehouse: { id: String(t.fromWarehouseId), name: n.get(String(t.fromWarehouseId)) }, toWarehouse: { id: String(t.toWarehouseId), name: n.get(String(t.toWarehouseId)) } })), meta)
})
inventoryRouter.get("/transfers/:id", requirePermission("inventory:read"), async (req, res) => { const t = await StockTransfer.findOne({ _id: String(req.params.id), orgId: ctxOf(req).orgId }); if (!t) throw notFound("Transfer"); ok(res, await tDTO(t)) })
inventoryRouter.post("/transfers", requirePermission("inventory:write"), validateBody(z.object({ fromWarehouseId: zId, toWarehouseId: zId, items: z.array(z.object({ batchId: zId, quantity: z.number().int().min(1) })).min(1).max(100), notes: z.string().max(1000).optional() })), async (req, res) => {
  const ctx = ctxOf(req)
  const b = req.body as { fromWarehouseId: string; toWarehouseId: string; items: { batchId: string; quantity: number }[]; notes?: string }
  if (b.fromWarehouseId === b.toWarehouseId) throw new AppError("VALIDATION_ERROR", "Choose two different warehouses")
  const ws = await Warehouse.find({ _id: { $in: [b.fromWarehouseId, b.toWarehouseId] }, orgId: ctx.orgId, status: "active" })
  if (ws.length !== 2) throw notFound("Warehouse")
  const batches = await Batch.find({ _id: { $in: b.items.map((i) => i.batchId) }, orgId: ctx.orgId, warehouseId: b.fromWarehouseId })
  if (batches.length !== new Set(b.items.map((i) => i.batchId)).size) throw new AppError("VALIDATION_ERROR", "All batches must be in the source warehouse")
  const names = new Map((await Product.find({ _id: { $in: batches.map((x) => x.productId) } }).select("name storage").lean()).map((p) => [String(p._id), p]))
  const dest = ws.find((w) => String(w._id) === b.toWarehouseId)!
  for (const x of batches) if (["refrigerated", "frozen"].includes(names.get(String(x.productId))?.storage?.condition ?? "") && !dest.coldChain) throw new AppError("VALIDATION_ERROR", `${dest.name} cannot hold cold-chain products`)
  const t = await StockTransfer.create({ number: await nextNumber("TRF"), orgId: ctx.orgId, fromWarehouseId: b.fromWarehouseId, toWarehouseId: b.toWarehouseId, notes: b.notes, createdBy: actor(ctx), items: b.items.map((i) => { const x = batches.find((y) => String(y._id) === i.batchId)!; return { batchId: x._id, batchNumber: x.batchNumber, productName: names.get(String(x.productId))?.name, quantity: i.quantity } }) })
  created(res, await tDTO(t))
})
/** Dispatch: units leave the source (atomic, only free stock). Receive: they land in a destination batch with the same number/expiry. */
inventoryRouter.post("/transfers/:id/dispatch", requirePermission("inventory:write"), async (req, res) => {
  const ctx = ctxOf(req)
  const t = await withTransaction(async (s) => {
    const t = await StockTransfer.findOne({ _id: String(req.params.id), orgId: ctx.orgId, status: "draft" }).session(s)
    if (!t) throw invalidState("Only draft transfers can be dispatched")
    for (const i of t.items) {
      const b = await Batch.findOneAndUpdate({ _id: i.batchId, orgId: ctx.orgId, status: "available", $expr: { $gte: [{ $subtract: ["$quantity", { $add: ["$reserved", "$quarantined", "$damaged"] }] }, i.quantity] } }, { $inc: { quantity: -i.quantity! } }, { new: true, session: s })
      if (!b) throw new AppError("INSUFFICIENT_STOCK", `Batch ${i.batchNumber}: not enough free stock`)
      await Movement.create([{ orgId: ctx.orgId, type: "transfer_out", batchId: b._id, productId: b.productId, warehouseId: b.warehouseId, quantity: -i.quantity!, balanceAfter: b.quantity, reference: { type: "transfer", id: String(t._id), number: t.number }, performedBy: actor(ctx) }], { session: s })
    }
    t.status = "in_transit"
    await t.save({ session: s })
    return t
  })
  ok(res, await tDTO(t))
})
inventoryRouter.post("/transfers/:id/receive", requirePermission("inventory:write"), async (req, res) => {
  const ctx = ctxOf(req)
  const t = await withTransaction(async (s) => {
    const t = await StockTransfer.findOne({ _id: String(req.params.id), orgId: ctx.orgId, status: "in_transit" }).session(s)
    if (!t) throw invalidState("Only in-transit transfers can be received")
    for (const i of t.items) {
      const src = await Batch.findById(i.batchId).session(s)
      if (!src) throw notFound("Batch")
      const dest = await Batch.findOneAndUpdate({ orgId: ctx.orgId, productId: src.productId, warehouseId: t.toWarehouseId, batchNumber: src.batchNumber }, { $inc: { quantity: i.quantity! }, $setOnInsert: { variantId: src.variantId, manufacturedAt: src.manufacturedAt, expiresAt: src.expiresAt, costPrice: src.costPrice, status: src.status === "recalled" ? "recalled" : "available", reference: t.number } }, { upsert: true, new: true, session: s })
      i.destBatchId = dest._id
      await Movement.create([{ orgId: ctx.orgId, type: "transfer_in", batchId: dest._id, productId: dest.productId, warehouseId: dest.warehouseId, quantity: i.quantity!, balanceAfter: dest.quantity, reference: { type: "transfer", id: String(t._id), number: t.number }, performedBy: actor(ctx) }], { session: s })
    }
    t.status = "received"
    await t.save({ session: s })
    return t
  })
  ok(res, await tDTO(t))
})
inventoryRouter.post("/transfers/:id/cancel", requirePermission("inventory:write"), async (req, res) => {
  const t = await StockTransfer.findOneAndUpdate({ _id: String(req.params.id), orgId: ctxOf(req).orgId, status: "draft" }, { status: "cancelled" }, { new: true })
  if (!t) throw invalidState("Only draft transfers can be cancelled (in-transit stock must be received)")
  ok(res, await tDTO(t))
})

/* ------------------------------- Recalls ------------------------------- */
/**
 * Seller-initiated (or admin) recall: blocks affected batches immediately, releases unshipped reservations,
 * flags buyer stock with the same batch, and notifies affected buyers + admins.
 */
export async function initiateRecall(params: { initiatedBy: "seller" | "admin"; sellerOrgId: string; productId: string; batchIds: string[]; reason: string; severity: "class_i" | "class_ii" | "class_iii"; notifyBuyers: boolean; instructions?: string; actor: { id: string; name: string; type: "seller" | "admin" } }) {
  const product = await Product.findOne({ _id: params.productId, orgId: params.sellerOrgId })
  if (!product) throw notFound("Product")
  const batches = await Batch.find({ _id: { $in: params.batchIds }, orgId: params.sellerOrgId, productId: product._id })
  if (!batches.length || batches.length !== new Set(params.batchIds).size) throw new AppError("VALIDATION_ERROR", "Select batches of this product")
  const recall = await withTransaction(async (s) => {
    await Batch.updateMany({ _id: { $in: batches.map((b) => b._id) } }, { $set: { status: "recalled" } }, { session: s })
    const resv = await StockReservation.find({ batchId: { $in: batches.map((b) => b._id) }, status: { $in: ["held", "committed"] } }).session(s)
    const soIds = [...new Set(resv.map((r) => String(r.sellerOrderId)).filter((x) => x !== "undefined"))]
    // Release only reservations on recalled batches; healthy allocations on the same orders stay intact.
    for (const r of resv) {
      const upd = await StockReservation.updateOne({ _id: r._id, status: r.status }, { $set: { status: "released" } }, { session: s })
      if (upd.modifiedCount) await Batch.updateOne({ _id: r.batchId, reserved: { $gte: r.quantity } }, { $inc: { reserved: -r.quantity } }, { session: s })
    }
    for (const id of soIds) {
      const so = await SellerOrder.findById(id).session(s)
      if (!so) continue
      for (const it of so.items) it.allocations = it.allocations.filter((a) => !batches.some((b) => String(b._id) === String(a.batchId))) as typeof it.allocations
      await so.save({ session: s })
      await OrderEvent.create([{ sellerOrderId: so._id, orderId: so.orderId, status: so.status, note: "Allocated batch recalled; re-allocation required before shipping", actor: { name: "Recall", side: "system" } }], { session: s })
    }
    const ships = await Shipment.find({ sellerOrgId: params.sellerOrgId, "items.batchId": { $in: batches.map((b) => b._id) } }).session(s)
    const byBuyer = new Map<string, { buyerOrgId: unknown; name?: string | null; quantity: number }>()
    for (const sh of ships) for (const i of sh.items) if (batches.some((b) => String(b._id) === String(i.batchId))) { const k = String(sh.buyerOrgId); const cur = byBuyer.get(k) ?? { buyerOrgId: sh.buyerOrgId, name: sh.buyer?.name, quantity: 0 }; cur.quantity += i.quantity ?? 0; byBuyer.set(k, cur) }
    await BuyerStockItem.updateMany({ productId: product._id, batchNumber: { $in: batches.map((b) => b.batchNumber) } }, { $set: { status: "recalled" } }, { session: s })
    const [rc] = await Recall.create([{ number: await nextNumber("RCL", s), initiatedBy: params.initiatedBy, sellerOrgId: params.sellerOrgId, productId: product._id, productName: product.name, batchIds: batches.map((b) => b._id), batchNumbers: batches.map((b) => b.batchNumber), reason: params.reason, severity: params.severity, instructions: params.instructions, status: params.notifyBuyers ? "notifying" : "open", affectedBuyers: [...byBuyer.values()].map((x) => ({ buyerOrgId: x.buyerOrgId, name: x.name, quantity: x.quantity, notifiedAt: params.notifyBuyers ? new Date() : undefined })), createdBy: { id: params.actor.id, name: params.actor.name } }], { session: s })
    await appendAudit({ actor: params.actor, action: "recall.initiated", entity: { type: "recall", id: String(rc._id), label: rc.number }, reason: params.reason, changes: [{ field: "batches", from: null, to: batches.map((b) => b.batchNumber).join(", ") }, { field: "severity", from: null, to: params.severity }] }, s)
    return rc
  })
  await notifyAdmins({ event: "recall.notice", title: `Recall ${recall.number}: ${product.name}`, body: `${params.severity.replace("_", " ").toUpperCase()} · batches ${recall.batchNumbers.join(", ")}`, link: `/compliance/recalls/${recall._id}`, critical: true }, "recalls:manage").catch(() => undefined)
  if (params.notifyBuyers) await notifyRecallBuyers(recall)
  return recall
}

export async function notifyRecallBuyers(rc: InstanceType<typeof Recall>) {
  for (const b of rc.affectedBuyers) await notifyOrg(String(b.buyerOrgId), { event: "recall.notice", title: `Product recall: ${rc.productName}`, body: `Batches ${rc.batchNumbers.join(", ")}. Stop dispensing immediately. ${rc.instructions ?? "Return affected stock to the supplier."}`, link: `/account/inventory?alert=recalled`, critical: true }).catch(() => undefined)
  await Recall.updateOne({ _id: rc._id }, { $set: { status: "in_progress", "affectedBuyers.$[].notifiedAt": new Date() } })
}

const recallSchema = z.object({ productId: zId, batchIds: z.array(zId).min(1).max(50), reason: z.string().trim().min(10).max(2000), severity: z.enum(["class_i", "class_ii", "class_iii"]), notifyBuyers: z.boolean().default(true), instructions: z.string().max(2000).optional() })
inventoryRouter.get("/recalls", requirePermission("inventory:read"), async (req, res) => { const { items, meta } = await paginate(Recall, req.query as Record<string, unknown>, { search: ["number", "productName", "batchNumbers"], filters: { status: { path: "status" }, severity: { path: "severity" } }, dateField: "createdAt" }, { sellerOrgId: ctxOf(req).orgId }); ok(res, items, meta) })
inventoryRouter.get("/recalls/:id", requirePermission("inventory:read"), async (req, res) => { const r = await Recall.findOne({ _id: String(req.params.id), sellerOrgId: ctxOf(req).orgId }); if (!r) throw notFound("Recall"); ok(res, r) })
inventoryRouter.post("/recalls", requirePermission("inventory:write"), validateBody(recallSchema), async (req, res) => {
  const ctx = ctxOf(req)
  created(res, await initiateRecall({ ...req.body, initiatedBy: "seller", sellerOrgId: ctx.orgId!, actor: actorOf(ctx) as never }))
})
inventoryRouter.post("/recalls/:id/complete", requirePermission("inventory:write"), validateBody(z.object({ notes: z.string().trim().min(3).max(2000) })), async (req, res) => {
  const ctx = ctxOf(req)
  const r = await Recall.findOne({ _id: String(req.params.id), sellerOrgId: ctx.orgId })
  if (!r) throw notFound("Recall")
  if (r.status === "closed") throw invalidState("Recall already closed")
  r.status = "closed"
  r.closedAt = new Date()
  r.closureNotes = req.body.notes
  await r.save()
  await appendAudit({ actor: actorOf(ctx), action: "recall.closed", entity: { type: "recall", id: String(r._id), label: r.number }, reason: req.body.notes, ip: ctx.ip })
  ok(res, r)
})

/* ------------------------------- Warehouses ------------------------------- */
export const warehousesRouter = crud({
  model: Warehouse, entity: "Warehouse", read: "inventory:read", write: "inventory:write", scope: byOrg(), stamp: byOrg(), remove: "soft",
  list: { search: ["name", "code"], filters: { status: { path: "status" }, coldChain: { path: "coldChain", type: "bool" } } },
  create: z.object({ name: z.string().trim().min(2).max(120), code: z.string().trim().min(1).max(20), address: zAddress, coldChain: z.boolean().default(false), managerId: zId.optional() }),
  update: z.object({ name: z.string().trim().min(2).max(120).optional(), address: zAddress.optional(), coldChain: z.boolean().optional(), managerId: zId.optional(), status: z.enum(["active", "inactive"]).optional() }),
  beforeUpdate: async (ctx, d, doc) => {
    if (d.status === "inactive" && (await Batch.exists({ warehouseId: doc._id, quantity: { $gt: 0 } }))) throw invalidState("Move stock out before deactivating this warehouse")
    if (d.coldChain === false && doc.coldChain) d.coldChainVerified = false
    return d
  },
})
