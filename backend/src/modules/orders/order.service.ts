import type { ClientSession, Types } from "mongoose"
import { AppError, invalidState, notFound } from "../../lib/errors.js"
import { logger } from "../../lib/logger.js"
import { toMajor } from "../../lib/money.js"
import { withTransaction } from "../../lib/mongo.js"
import { paginate, type ListSpec } from "../../lib/query.js"
import { actorOf, type Ctx } from "../../middleware/context.js"
import { appendAudit } from "../audit/audit.model.js"
import { nextNumber } from "../common/counter.model.js"
import { CreditAccount, Invoice, Payment, Refund } from "../finance/finance.models.js"
import { postDeliveryLedger } from "../finance/commission.service.js"
import { Organization } from "../identity/models.js"
import { Batch, StockReservation, Warehouse } from "../inventory/inventory.models.js"
import { releaseReservations, reserveFefo } from "../inventory/stock.service.js"
import { notifyOrg } from "../notifications/notify.js"
import { getSettings } from "../settings/settings.model.js"
import { logoMap, supplierSummary } from "./dto.js"
import { Order, OrderEvent, SellerOrder } from "./order.models.js"
import { Shipment } from "./shipment.model.js"

type SO = InstanceType<typeof SellerOrder>

/** Allowed forward transitions for the seller. Everything else is rejected. */
const SELLER_TRANSITIONS: Record<string, string[]> = {
  pending: ["confirmed", "rejected"],
  confirmed: ["processing", "packed", "cancelled"],
  processing: ["packed", "cancelled"],
  partially_fulfilled: ["shipped", "delivered"],
  packed: ["shipped"],
  shipped: ["delivered"],
  delivered: ["completed"],
}
export const canTransition = (from: string, to: string) => SELLER_TRANSITIONS[from]?.includes(to) ?? false

const OFFLINE_PAYMENT = ["bank_transfer", "cash_on_delivery", "cheque", "credit"]

/** Orders placed on hold by KM Pharma cannot progress until released. */
export async function assertNotOnHold(so: SO, session?: ClientSession) {
  const master = await Order.findById(so.orderId).select("onHold holdReason").session(session ?? null)
  if (master?.onHold) throw invalidState(`This order is on hold by KM Pharma${master.holdReason ? `: ${master.holdReason}` : ""}`)
}

async function event(so: SO, status: string, note: string | undefined, actor: { id?: string; name: string; side: string }, session?: ClientSession) {
  await OrderEvent.create([{ sellerOrderId: so._id, orderId: so.orderId, status, note, actor }], { session })
}

/* ------------------------------- DTOs ------------------------------- */
async function timeline(id: Types.ObjectId) {
  const ev = await OrderEvent.find({ sellerOrderId: id }).sort({ createdAt: 1 }).lean()
  return ev.map((e) => ({ id: String(e._id), status: e.status, note: e.note, actor: e.actor?.name ? { id: e.actor.id, name: e.actor.name, side: e.actor.side } : undefined, createdAt: e.createdAt }))
}

async function warehouseNames(sos: SO[]) {
  const ids = sos.flatMap((s) => s.items.flatMap((i) => i.allocations.map((a) => a.warehouseId))).filter(Boolean)
  const whs = await Warehouse.find({ _id: { $in: ids } }).select("name").lean()
  return new Map(whs.map((w) => [String(w._id), w.name]))
}

const itemDTO = (i: SO["items"][number], wh: Map<string, string>) => ({
  id: String(i._id), product: { id: String(i.productId), name: i.product?.name ?? "", sku: i.product?.sku ?? "", slug: i.product?.slug, strength: i.product?.strength },
  variantId: i.variantId ? String(i.variantId) : undefined, quantity: i.quantity, fulfilledQty: i.fulfilledQty, receivedQty: i.receivedQty, freeQty: i.freeQty,
  unitPrice: toMajor(i.unitPrice), discount: toMajor(i.discount), taxRate: i.taxRate, tax: toMajor(i.tax), total: toMajor(i.total),
  allocations: i.allocations.map((a) => ({ batchId: String(a.batchId), batchNumber: a.batchNumber, expiresAt: a.expiresAt, quantity: a.quantity, warehouseName: wh.get(String(a.warehouseId)) ?? "" })),
})

const money = (so: SO) => ({ subtotal: toMajor(so.subtotal), discount: toMajor(so.discount), tax: toMajor(so.tax), shipping: toMajor(so.shipping), total: toMajor(so.total) })

export async function sellerOrderDTO(so: SO, full = true) {
  const wh = full ? await warehouseNames([so]) : new Map()
  const [inv, ships, tl] = full ? await Promise.all([
    so.invoiceId ? Invoice.findById(so.invoiceId).select("number").lean() : null,
    Shipment.find({ sellerOrderId: so._id }).select("number status").lean(),
    timeline(so._id),
  ]) : [null, [], []]
  return {
    id: String(so._id), number: so.number,
    buyer: { id: String(so.buyerOrgId), name: so.buyer?.name ?? "", type: so.buyer?.type, email: so.buyer?.email, phone: so.buyer?.phone, licenseNumber: so.buyer?.licenseNumber },
    items: so.items.map((i) => itemDTO(i, wh)), status: so.status, paymentStatus: so.paymentStatus, paymentMethod: so.paymentMethod, ...money(so), currency: so.currency,
    shippingAddress: so.shippingAddress, invoice: inv ? { id: String(inv._id), number: inv.number } : undefined,
    shipments: ships.map((s) => ({ id: String(s._id), number: s.number, status: s.status })),
    rfqId: so.rfqId ? String(so.rfqId) : undefined, contractId: so.contractId ? String(so.contractId) : undefined, notes: so.notes,
    rejectionReason: so.rejectionReason, cancellationReason: so.cancellationRequest?.reason, cancellationRequest: so.cancellationRequest?.status ? so.cancellationRequest : undefined,
    commissionEstimate: toMajor(so.commissionEstimate), poReference: so.poReference, timeline: tl, placedAt: so.placedAt,
  }
}

type BuyerCtx = { sellers: Map<string, InstanceType<typeof Organization>>; logo: Awaited<ReturnType<typeof logoMap>>; returnWindowMs: number }

/** Loads everything buyerOrderDTO needs for many orders with a constant number of queries. */
async function buyerDtoContext(sos: SO[]): Promise<BuyerCtx> {
  const [sellers, settings] = await Promise.all([Organization.find({ _id: { $in: [...new Set(sos.map((s) => String(s.sellerOrgId)))] } }), getSettings()])
  return { sellers: new Map(sellers.map((o) => [String(o._id), o])), logo: await logoMap(sellers), returnWindowMs: (settings.policies?.returnWindowDays ?? 7) * 864e5 }
}

export async function buyerOrderDTO(so: SO, full = true, pre?: BuyerCtx) {
  const c = pre ?? (await buyerDtoContext([so]))
  const seller = c.sellers.get(String(so.sellerOrgId))
  const logo = c.logo
  const wh = new Map<string, string>()
  const [inv, ships, tl] = full ? await Promise.all([
    so.invoiceId ? Invoice.findById(so.invoiceId).select("number").lean() : null,
    Shipment.find({ sellerOrderId: so._id }).lean(),
    timeline(so._id),
  ]) : [null, [], []]
  const returnWindow = c.returnWindowMs
  const inReturnWindow = !!so.deliveredAt && Date.now() - so.deliveredAt.getTime() < returnWindow
  return {
    id: String(so._id), number: so.number, checkoutId: "", poNumber: so.poNumber, purchaseOrderId: so.purchaseOrderId ? String(so.purchaseOrderId) : undefined,
    supplier: seller ? supplierSummary(seller, logo) : { id: String(so.sellerOrgId), name: so.seller?.name ?? "" },
    branch: { id: String(so.branch?.id ?? ""), name: so.branch?.name ?? "" },
    items: so.items.map((i) => { const d = itemDTO(i, wh); return { ...d, product: { id: d.product.id, slug: d.product.slug, name: d.product.name, strength: d.product.strength } } }),
    status: so.status, paymentStatus: so.paymentStatus, paymentMethod: so.paymentMethod, ...money(so), currency: so.currency,
    shippingAddress: so.shippingAddress,
    shipments: ships.map((s) => ({
      id: String(s._id), number: s.number, status: s.status, trackingNumber: s.trackingNumber, carrier: s.deliveryPartner?.name, coldChain: s.coldChain,
      items: s.items.map((x) => ({ orderItemId: String(x.orderItemId), productName: x.productName, batchNumber: x.batchNumber, expiresAt: x.expiresAt, quantity: x.quantity })),
      events: s.events.map((e) => ({ status: e.status, location: e.location, note: e.note, createdAt: e.createdAt })), deliveredAt: s.deliveredAt, receiptConfirmed: !!s.receiptConfirmedAt,
      currentLocation: s.currentLocation?.at ? s.currentLocation : undefined, eta: s.eta,
    })),
    invoice: inv ? { id: String(inv._id), number: inv.number } : undefined,
    timeline: tl,
    actions: {
      cancel: ["pending_approval", "pending", "confirmed", "processing"].includes(so.status) && so.cancellationRequest?.status !== "pending",
      return: ["delivered", "completed"].includes(so.status) && inReturnWindow,
      dispute: ["shipped", "delivered", "completed", "returned"].includes(so.status),
      review: ["delivered", "completed"].includes(so.status),
      confirmDelivery: ships.some((s) => s.status === "delivered" && !s.receiptConfirmedAt) || so.status === "shipped",
      reorder: true,
    },
    placedAt: so.placedAt,
  }
}

const LIST: ListSpec = {
  search: ["number", "buyer.name", "seller.name", "poNumber", "items.product.name"],
  sort: { placedAt: "placedAt", total: "total", status: "status", number: "number", createdAt: "placedAt" },
  defaultSort: "-placedAt",
  filters: { status: { path: "status" }, paymentStatus: { path: "paymentStatus" }, paymentMethod: { path: "paymentMethod" }, buyerId: { path: "buyerOrgId", type: "id" }, supplierId: { path: "sellerOrgId", type: "id" }, branchId: { path: "branch.id", type: "id" } },
  dateField: "placedAt",
}

export async function listSellerOrders(ctx: Ctx, q: Record<string, unknown>) {
  const r = await paginate(SellerOrder, q, LIST, { sellerOrgId: ctx.orgId, status: { $ne: "pending_approval" } })
  return { items: await Promise.all(r.items.map((so) => sellerOrderDTO(so, false))), meta: r.meta }
}

export async function listBuyerOrders(ctx: Ctx, q: Record<string, unknown>) {
  const scope: Record<string, unknown> = { buyerOrgId: ctx.orgId }
  if (ctx.branchIds.length) scope["branch.id"] = { $in: ctx.branchIds }
  const r = await paginate(SellerOrder, q, LIST, scope)
  const pre = await buyerDtoContext(r.items)
  return { items: await Promise.all(r.items.map((so) => buyerOrderDTO(so, false, pre))), meta: r.meta }
}

export async function sellerOrder(ctx: Ctx, id: string, session?: ClientSession) {
  const so = await SellerOrder.findOne({ _id: id, sellerOrgId: ctx.orgId }).session(session ?? null)
  if (!so) throw notFound("Order")
  return so
}

export async function buyerOrder(ctx: Ctx, id: string, session?: ClientSession) {
  const so = await SellerOrder.findOne({ _id: id, buyerOrgId: ctx.orgId, ...(ctx.branchIds.length ? { "branch.id": { $in: ctx.branchIds } } : {}) }).session(session ?? null)
  if (!so) throw notFound("Order")
  return so
}

const sellerActor = (ctx: Ctx) => ({ id: ctx.userId, name: ctx.name, side: "seller" })
const notifyBuyer = (so: SO, title: string, body: string) =>
  notifyOrg(String(so.buyerOrgId), { event: "order.updated", title, body, link: `/account/orders/${so._id}` }).catch((e) => logger.warn({ err: e }, "notify failed"))

/* ------------------------------- Seller actions ------------------------------- */
export async function confirm(ctx: Ctx, id: string, note?: string) {
  const so = await withTransaction(async (s) => {
    const so = await sellerOrder(ctx, id, s)
    if (!canTransition(so.status, "confirmed")) throw invalidState(`Cannot confirm an order that is ${so.status}`)
    await assertNotOnHold(so, s)
    // Allocations were reserved at checkout; ensure they still exist (e.g. not swept).
    const held = await StockReservation.countDocuments({ sellerOrderId: so._id, status: "committed" }).session(s)
    if (!held) await allocateFefo(so, s)
    so.status = "confirmed"
    await so.save({ session: s })
    await event(so, "confirmed", note, sellerActor(ctx), s)
    await appendAudit({ actor: actorOf(ctx), action: "order.confirmed", entity: { type: "seller_order", id, label: so.number }, ip: ctx.ip }, s)
    return so
  })
  await notifyBuyer(so, `Order ${so.number} confirmed`, `${so.seller?.name} confirmed your order.`)
  return sellerOrderDTO(so)
}

/** Releases stock, credit, and creates a refund request for anything already paid. */
async function unwind(so: SO, reason: string, source: "cancellation" | "admin", s: ClientSession) {
  await releaseReservations({ sellerOrderId: so._id }, s)
  if (so.creditUsed) await CreditAccount.updateOne({ sellerOrgId: so.sellerOrgId, buyerOrgId: so.buyerOrgId, used: { $gte: so.total } }, { $inc: { used: -so.total } }, { session: s })
  if (so.paymentStatus === "paid") {
    const pay = await Payment.findOne({ sellerOrderIds: so._id, status: "success" }).session(s)
    await Refund.create([{ reference: await nextNumber("RFD", s), sellerOrderId: so._id, orderId: so.orderId, buyerOrgId: so.buyerOrgId, sellerOrgId: so.sellerOrgId, paymentId: pay?._id, amount: so.total, reason, source, status: "approved" }], { session: s })
  }
  // A bill issued at payment time is voided when the order is cancelled (the refund record covers the money).
  if (so.invoiceId) await Invoice.updateOne({ _id: so.invoiceId, status: { $ne: "void" } }, { $set: { status: "void" } }, { session: s })
  // The buyer must not be charged for a cancelled sub-order: take it (and its amount) off any open payment.
  await Payment.updateMany({ sellerOrderIds: so._id, status: { $in: ["pending", "awaiting_verification"] } }, { $pull: { sellerOrderIds: so._id }, $inc: { amount: -so.total } }, { session: s })
  await Payment.updateMany({ orderId: so.orderId, type: "order_payment", status: { $in: ["pending", "awaiting_verification"] }, sellerOrderIds: { $size: 0 } },{ $set: { status: "failed", failureReason: "All orders on this payment were cancelled" } }, { session: s })
}

export async function reject(ctx: Ctx, id: string, reason: string) {
  const so = await withTransaction(async (s) => {
    const so = await sellerOrder(ctx, id, s)
    if (!canTransition(so.status, "rejected")) throw invalidState(`Cannot reject an order that is ${so.status}`)
    await unwind(so, reason, "cancellation", s)
    so.status = "rejected"
    so.rejectionReason = reason
    await so.save({ session: s })
    await event(so, "rejected", reason, sellerActor(ctx), s)
    await appendAudit({ actor: actorOf(ctx), action: "order.rejected", entity: { type: "seller_order", id, label: so.number }, reason, ip: ctx.ip }, s)
    return so
  })
  await notifyBuyer(so, `Order ${so.number} rejected`, reason)
  return sellerOrderDTO(so)
}

async function allocateFefo(so: SO, s: ClientSession) {
  const shelf = ((await getSettings()).policies?.minShelfLifeMonths ?? 6) * 30
  await releaseReservations({ sellerOrderId: so._id }, s)
  for (const item of so.items) {
    const remaining = item.quantity + item.freeQty - item.fulfilledQty
    item.allocations.splice(0, item.allocations.length)
    if (remaining <= 0) continue
    const allocs = await reserveFefo({ sellerOrgId: String(so.sellerOrgId), buyerOrgId: String(so.buyerOrgId), productId: String(item.productId), variantId: item.variantId ? String(item.variantId) : undefined, quantity: remaining, minShelfLifeDays: shelf, sellerOrderId: String(so._id), expiresAt: new Date(Date.now() + 30 * 864e5), session: s })
    const res = await StockReservation.find({ sellerOrderId: so._id, productId: item.productId, status: "held" }).session(s)
    for (const a of allocs) {
      const r = res.find((x) => String(x.batchId) === a.batchId && x.quantity === a.quantity)
      item.allocations.push({ batchId: a.batchId, batchNumber: a.batchNumber, expiresAt: a.expiresAt, warehouseId: a.warehouseId, quantity: a.quantity, reservationId: r?._id })
    }
  }
  await StockReservation.updateMany({ sellerOrderId: so._id, status: "held" }, { $set: { status: "committed" } }, { session: s })
}

export async function allocate(ctx: Ctx, id: string) {
  const so = await withTransaction(async (s) => {
    const so = await sellerOrder(ctx, id, s)
    if (!["pending", "confirmed", "processing", "partially_fulfilled"].includes(so.status)) throw invalidState("Allocation is only possible before packing")
    await allocateFefo(so, s)
    await so.save({ session: s })
    await event(so, so.status, "Batches re-allocated (FEFO)", sellerActor(ctx), s)
    return so
  })
  return sellerOrderDTO(so)
}

/** Manual allocation: specific batches per line. Each batch is reserved atomically; quantities must equal the open quantity. */
export async function saveAllocations(ctx: Ctx, id: string, body: { items: { orderItemId: string; allocations: { batchId: string; quantity: number }[] }[] }) {
  const shelfDays = ((await getSettings()).policies?.minShelfLifeMonths ?? 6) * 30
  const so = await withTransaction(async (s) => {
    const so = await sellerOrder(ctx, id, s)
    if (!["pending", "confirmed", "processing", "partially_fulfilled"].includes(so.status)) throw invalidState("Allocation is only possible before packing")
    await releaseReservations({ sellerOrderId: so._id }, s)
    const minExpiry = new Date(Date.now() + shelfDays * 864e5)
    for (const line of body.items) {
      const item = so.items.id(line.orderItemId)
      if (!item) throw notFound("Order item")
      const need = item.quantity + item.freeQty - item.fulfilledQty
      const total = line.allocations.reduce((a, b) => a + b.quantity, 0)
      if (total !== need) throw new AppError("VALIDATION_ERROR", `${item.product?.name}: allocate exactly ${need} units`)
      item.allocations.splice(0, item.allocations.length)
      for (const a of line.allocations) {
        const b = await Batch.findOneAndUpdate(
          { _id: a.batchId, orgId: ctx.orgId, productId: item.productId, ...(item.variantId ? { variantId: item.variantId } : {}), status: "available", expiresAt: { $gt: minExpiry }, $expr: { $gte: [{ $subtract: ["$quantity", { $add: ["$reserved", "$quarantined", "$damaged"] }] }, a.quantity] } },
          { $inc: { reserved: a.quantity } }, { session: s, new: true },
        )
        if (!b) throw new AppError("INSUFFICIENT_STOCK", `Batch cannot cover ${a.quantity} units (stock, status or shelf life)`)
        const [r] = await StockReservation.create([{ sellerOrgId: ctx.orgId, buyerOrgId: so.buyerOrgId, sellerOrderId: so._id, batchId: b._id, productId: item.productId, variantId: item.variantId, quantity: a.quantity, expiresAt: new Date(Date.now() + 30 * 864e5), status: "committed" }], { session: s })
        item.allocations.push({ batchId: b._id, batchNumber: b.batchNumber, expiresAt: b.expiresAt, warehouseId: b.warehouseId, quantity: a.quantity, reservationId: r._id })
      }
    }
    await so.save({ session: s })
    await event(so, so.status, "Batches allocated manually", sellerActor(ctx), s)
    await appendAudit({ actor: actorOf(ctx), action: "order.allocation_changed", entity: { type: "seller_order", id, label: so.number }, ip: ctx.ip }, s)
    return so
  })
  return sellerOrderDTO(so)
}

export async function setStatus(ctx: Ctx, id: string, status: "processing" | "packed", note?: string) {
  const so = await withTransaction(async (s) => {
    const so = await sellerOrder(ctx, id, s)
    if (!canTransition(so.status, status)) throw invalidState(`Cannot move an order from ${so.status} to ${status}`)
    await assertNotOnHold(so, s)
    so.status = status
    await so.save({ session: s })
    await event(so, status, note, sellerActor(ctx), s)
    return so
  })
  await notifyBuyer(so, `Order ${so.number} is ${status}`, note ?? "")
  return sellerOrderDTO(so)
}

export async function handleCancellation(ctx: Ctx, id: string, decision: "approve" | "decline", reason?: string) {
  const so = await withTransaction(async (s) => {
    const so = await sellerOrder(ctx, id, s)
    if (so.status !== "cancellation_requested") throw invalidState("No pending cancellation request")
    const prev = (so.cancellationRequest as { previousStatus?: string } | undefined)?.previousStatus ?? "confirmed"
    if (decision === "approve") {
      await unwind(so, so.cancellationRequest?.reason ?? "Cancelled at buyer request", "cancellation", s)
      so.status = "cancelled"
    } else so.status = prev as SO["status"]
    so.cancellationRequest = { ...so.cancellationRequest, status: decision === "approve" ? "approved" : "declined" } as SO["cancellationRequest"]
    await so.save({ session: s })
    await event(so, so.status, decision === "approve" ? "Cancellation approved" : `Cancellation declined${reason ? `: ${reason}` : ""}`, sellerActor(ctx), s)
    await appendAudit({ actor: actorOf(ctx), action: `order.cancellation_${decision}d`, entity: { type: "seller_order", id, label: so.number }, reason, ip: ctx.ip }, s)
    return so
  })
  await notifyBuyer(so, `Cancellation ${decision === "approve" ? "approved" : "declined"}: ${so.number}`, reason ?? "")
  return sellerOrderDTO(so)
}

/** Issues the tax invoice from the immutable price snapshot. Idempotent (one invoice per sub-order). */
export async function issueInvoice(so: SO, s: ClientSession) {
  if (so.invoiceId) return Invoice.findById(so.invoiceId).session(s)
  const settings = await getSettings()
  const days = so.creditUsed ? (await CreditAccount.findOne({ sellerOrgId: so.sellerOrgId, buyerOrgId: so.buyerOrgId }).session(s))?.creditDays ?? 30 : 0
  const [inv] = await Invoice.create([{
    number: await nextNumber("INV", s), sellerOrgId: so.sellerOrgId, buyerOrgId: so.buyerOrgId, sellerOrderId: so._id, orderNumber: so.number,
    lines: so.items.map((i) => ({ description: `${i.product?.name} ${i.product?.strength ?? ""}`.trim(), batchNumbers: i.allocations.map((a) => a.batchNumber!), quantity: i.quantity, freeQty: i.freeQty, unitPrice: i.unitPrice, discount: i.discount, taxRate: i.taxRate, tax: i.tax, total: i.total })),
    subtotal: so.subtotal, discount: so.discount, tax: so.tax, shipping: so.shipping, total: so.total,
    paid: so.paymentStatus === "paid" ? so.total : 0, status: so.paymentStatus === "paid" ? "paid" : "issued",
    dueAt: new Date(Date.now() + days * 864e5),
  }], { session: s })
  so.invoiceId = inv._id
  void settings
  return inv
}

export async function generateInvoice(ctx: Ctx, id: string) {
  const inv = await withTransaction(async (s) => {
    const so = await sellerOrder(ctx, id, s)
    if (["pending", "rejected", "cancelled", "pending_approval"].includes(so.status)) throw invalidState("Confirm the order before invoicing")
    const inv = await issueInvoice(so, s)
    await so.save({ session: s })
    return inv!
  })
  const { sendBill } = await import("../finance/billing.service.js")
  await sendBill(String(inv._id), "issued") // PDF email + SMS + in-app (no-op if already sent)
  return { id: String(inv._id), number: inv.number }
}

/** Shipping gate: online payments must be verified before goods leave. Offline methods ship on seller's judgement. */
export function assertShippable(so: SO) {
  if (!["confirmed", "processing", "packed", "partially_fulfilled"].includes(so.status)) throw invalidState(`Cannot ship an order that is ${so.status}`)
  if (!OFFLINE_PAYMENT.includes(so.paymentMethod ?? "") && so.paymentStatus !== "paid") throw invalidState("Payment has not been verified for this order")
}

/** Called when the last shipment is delivered (by seller update or buyer confirmation). */
export async function markDelivered(so: SO, actor: { id?: string; name: string; side: string }, s: ClientSession) {
  if (so.status === "delivered" || so.status === "completed") return
  const fullyShipped = so.items.every((i) => i.fulfilledQty >= i.quantity + i.freeQty)
  if (!fullyShipped) return
  so.status = "delivered"
  so.deliveredAt = new Date()
  await issueInvoice(so, s)
  await so.save({ session: s })
  await event(so, "delivered", undefined, actor, s)
  const seller = await Organization.findById(so.sellerOrgId).select("planId").session(s)
  await postDeliveryLedger(so as never, seller?.planId ? String(seller.planId) : undefined, s)
}

/* ------------------------------- Buyer actions ------------------------------- */
export async function buyerCancel(ctx: Ctx, id: string, reason: string) {
  const so = await withTransaction(async (s) => {
    const so = await buyerOrder(ctx, id, s)
    if (["pending_approval", "pending"].includes(so.status)) {
      await unwind(so, reason, "cancellation", s)
      so.status = "cancelled"
      so.cancellationRequest = { reason, status: "approved", requestedAt: new Date(), requestedBy: ctx.userId }
      await so.save({ session: s })
      await event(so, "cancelled", reason, { id: ctx.userId, name: ctx.name, side: "buyer" }, s)
    } else if (["confirmed", "processing"].includes(so.status)) {
      so.cancellationRequest = { reason, status: "pending", requestedAt: new Date(), requestedBy: ctx.userId, previousStatus: so.status } as SO["cancellationRequest"]
      so.status = "cancellation_requested"
      so.markModified("cancellationRequest")
      await so.save({ session: s })
      await event(so, "cancellation_requested", reason, { id: ctx.userId, name: ctx.name, side: "buyer" }, s)
    } else throw invalidState("This order can no longer be cancelled. Raise a return or dispute instead.")
    await appendAudit({ actor: actorOf(ctx), action: "order.cancel_requested", entity: { type: "seller_order", id, label: so.number }, reason, ip: ctx.ip }, s)
    return so
  })
  await notifyOrg(String(so.sellerOrgId), { event: "order.cancellation", title: `Cancellation ${so.status === "cancelled" ? "" : "requested "}for ${so.number}`, body: reason, link: `/orders/${so._id}` }, "orders:read").catch(() => undefined)
  return buyerOrderDTO(so)
}

export async function buyerConfirmDelivery(ctx: Ctx, id: string, shipmentId?: string) {
  const so = await withTransaction(async (s) => {
    const so = await buyerOrder(ctx, id, s)
    const ships = await Shipment.find({ sellerOrderId: so._id, ...(shipmentId ? { _id: shipmentId } : {}), status: { $in: ["in_transit", "out_for_delivery", "delivered", "picked"] } }).session(s)
    if (!ships.length) throw invalidState("No shipment awaiting confirmation")
    for (const sh of ships) {
      sh.status = "delivered"
      sh.deliveredAt ??= new Date()
      sh.receiptConfirmedAt = new Date()
      sh.events.push({ status: "delivered", note: `Receipt confirmed by ${ctx.name}`, createdAt: new Date() })
      await sh.save({ session: s })
    }
    const all = await Shipment.find({ sellerOrderId: so._id }).session(s)
    if (all.every((x) => x.status === "delivered")) await markDelivered(so, { id: ctx.userId, name: ctx.name, side: "buyer" }, s)
    return so
  })
  // Invoices issued at delivery (credit / cash-on-delivery orders) are billed too; already-sent bills are skipped.
  if (so.invoiceId) { const { sendBill } = await import("../finance/billing.service.js"); await sendBill(String(so.invoiceId), "issued") }
  return buyerOrderDTO(so)
}
