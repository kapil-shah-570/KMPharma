import { AppError, forbidden, invalidState, notFound } from "../../lib/errors.js"
import { toMajor } from "../../lib/money.js"
import { withTransaction } from "../../lib/mongo.js"
import { actorOf, type Ctx } from "../../middleware/context.js"
import { appendAudit } from "../audit/audit.model.js"
import { nextNumber } from "../common/counter.model.js"
import { assertOwnFiles, fileRefs, shareFiles } from "../files/files.service.js"
import { Payment, Refund } from "../finance/finance.models.js"
import { Batch } from "../inventory/inventory.models.js"
import { adjustBatch } from "../inventory/stock.service.js"
import { notifyAdmins, notifyOrg } from "../notifications/notify.js"
import { OrderEvent, SellerOrder } from "../orders/order.models.js"
import { getSettings } from "../settings/settings.model.js"
import { Dispute, ReturnRequest } from "./models.js"

type Ret = InstanceType<typeof ReturnRequest>
type Dsp = InstanceType<typeof Dispute>

export async function returnDTO(r: Ret) {
  const files = await fileRefs(r.attachmentIds)
  return { ...(r.toJSON() as object), attachments: r.attachmentIds.map((id) => files.get(String(id))).filter(Boolean) }
}

export async function disputeDTO(d: Dsp, side: "buyer" | "seller" | "admin") {
  const files = await fileRefs(d.attachmentIds)
  const j = d.toJSON() as Record<string, unknown>
  return { ...j, attachments: d.attachmentIds.map((id) => files.get(String(id))).filter(Boolean), messages: d.messages.map((x) => ({ id: String(x._id), author: x.author, side: x.side, message: x.message, createdAt: x.createdAt })), viewer: side }
}

/* ------------------------------- Returns ------------------------------- */
export async function createReturn(ctx: Ctx, body: { orderId: string; type: "return" | "replacement"; items: { orderItemId: string; quantity: number; reason: string; batchNumber?: string }[]; attachmentIds: string[]; notes?: string }) {
  await assertOwnFiles(ctx, body.attachmentIds)
  const so = await SellerOrder.findOne({ _id: body.orderId, buyerOrgId: ctx.orgId })
  if (!so) throw notFound("Order")
  if (!["delivered", "completed"].includes(so.status)) throw invalidState("Returns can be requested after delivery")
  const days = (await getSettings()).policies?.returnWindowDays ?? 7
  if (!so.deliveredAt || Date.now() - so.deliveredAt.getTime() > days * 864e5) throw invalidState(`The ${days}-day return window has closed. Raise a dispute instead.`)
  const prior = await ReturnRequest.find({ sellerOrderId: so._id, status: { $nin: ["rejected"] } })
  const already = new Map<string, number>()
  for (const p of prior) for (const i of p.items) already.set(String(i.orderItemId), (already.get(String(i.orderItemId)) ?? 0) + (i.quantity ?? 0))
  // Shipped batches are recorded on shipments (allocations are cleared once goods leave).
  const { Shipment } = await import("../orders/shipment.model.js")
  const shipped = (await Shipment.find({ sellerOrderId: so._id }).select("items").lean()).flatMap((s) => s.items)
  const items = body.items.map((l) => {
    const it = so.items.id(l.orderItemId)
    if (!it) throw notFound("Order item")
    const max = it.quantity + it.freeQty - (already.get(l.orderItemId) ?? 0)
    if (l.quantity > max) throw new AppError("VALIDATION_ERROR", `${it.product?.name}: at most ${max} units can be returned`)
    const alloc = shipped.find((x) => String(x.orderItemId) === l.orderItemId && (!l.batchNumber || x.batchNumber === l.batchNumber)) ?? it.allocations.find((a) => !l.batchNumber || a.batchNumber === l.batchNumber)
    if (l.batchNumber && !alloc) throw new AppError("VALIDATION_ERROR", `${it.product?.name}: batch ${l.batchNumber} was not delivered on this order`)
    // Refund per unit is the line's effective paid price spread over every delivered unit (paid + free), so returning
    // free goods can never refund more than the buyer paid for the line.
    const unitRefund = Math.floor(it.total / Math.max(1, it.quantity + it.freeQty))
    return { orderItemId: it._id, productId: it.productId, productName: it.product?.name, quantity: l.quantity, reason: l.reason, batchNumber: l.batchNumber ?? alloc?.batchNumber, batchId: alloc?.batchId, unitRefund }
  })
  const r = await ReturnRequest.create({ number: await nextNumber("RET"), sellerOrderId: so._id, order: { id: so._id, number: so.number }, buyerOrgId: so.buyerOrgId, sellerOrgId: so.sellerOrgId, buyer: { id: so.buyerOrgId, name: so.buyer?.name }, supplier: { id: so.sellerOrgId, name: so.seller?.name }, type: body.type, items, attachmentIds: body.attachmentIds, notes: body.notes, requestedBy: { id: ctx.userId, name: ctx.name } })
  await shareFiles(body.attachmentIds, String(so.sellerOrgId), ctx.orgId)
  await appendAudit({ actor: actorOf(ctx), action: "return.requested", entity: { type: "return", id: String(r._id), label: r.number }, ip: ctx.ip })
  await notifyOrg(String(so.sellerOrgId), { event: "order.updated", title: `Return requested: ${r.number}`, body: `${so.number}, ${items.length} line(s)`, link: `/orders/returns/${r._id}` }, "orders:read").catch(() => undefined)
  return returnDTO(r)
}

export async function decideReturn(ctx: Ctx, id: string, decision: "approve" | "reject", reason?: string) {
  const r = await ReturnRequest.findOne({ _id: id, sellerOrgId: ctx.orgId })
  if (!r) throw notFound("Return")
  if (r.status !== "requested") throw invalidState(`Return is ${r.status}`)
  if (decision === "reject" && !reason) throw new AppError("VALIDATION_ERROR", "Give a reason for rejecting")
  r.status = decision === "approve" ? "approved" : "rejected"
  r.decisionReason = reason
  await r.save()
  await appendAudit({ actor: actorOf(ctx), action: `return.${decision}d`, entity: { type: "return", id, label: r.number }, reason, ip: ctx.ip })
  await notifyOrg(String(r.buyerOrgId), { event: "order.updated", title: `Return ${r.number} ${r.status}`, body: reason ?? "Send the goods back with the return number.", link: `/account/returns/${r._id}` }).catch(() => undefined)
  return returnDTO(r)
}

/**
 * Seller records receipt + inspection. Every returned unit enters QUARANTINE on its batch; nothing becomes sellable
 * until a separate, audited quarantine release. Refund is raised for return-type requests.
 */
export async function receiveReturn(ctx: Ctx, id: string, body: { inspection: { orderItemId: string; condition: "resellable" | "damaged" | "expired" | "recalled"; quantity: number }[] }) {
  const out = await withTransaction(async (s) => {
    const r = await ReturnRequest.findOne({ _id: id, sellerOrgId: ctx.orgId }).session(s)
    if (!r) throw notFound("Return")
    if (r.status !== "approved") throw invalidState("Approve the return before receiving goods")
    for (const line of r.items) {
      const insp = body.inspection.filter((i) => i.orderItemId === String(line.orderItemId))
      const qty = insp.reduce((a, b) => a + b.quantity, 0)
      if (qty !== line.quantity) throw new AppError("VALIDATION_ERROR", `${line.productName}: inspect all ${line.quantity} units`)
      if (!line.batchId) throw invalidState(`${line.productName}: batch unknown; cannot receive into stock`)
      await adjustBatch({ orgId: ctx.orgId!, batchId: String(line.batchId), type: "return", quantity: line.quantity, reason: `Return ${r.number}`, actor: { id: ctx.userId, name: ctx.name }, session: s })
      const damaged = insp.filter((i) => i.condition !== "resellable").reduce((a, b) => a + b.quantity, 0)
      // Non-resellable units move from quarantine to damaged (still never sellable).
      const batchNow = await Batch.findById(line.batchId).select("status").session(s)
      if (damaged && batchNow && ["available", "quarantined"].includes(batchNow.status)) {
        await adjustBatch({ orgId: ctx.orgId!, batchId: String(line.batchId), type: "release_quarantine", quantity: damaged, reason: `Return ${r.number}: inspection failed`, actor: { id: ctx.userId, name: ctx.name }, session: s })
        await adjustBatch({ orgId: ctx.orgId!, batchId: String(line.batchId), type: "damage", quantity: damaged, reason: `Return ${r.number}: ${insp.map((i) => i.condition).join(", ")}`, actor: { id: ctx.userId, name: ctx.name }, session: s })
      }
    }
    r.inspection = body.inspection as never
    r.status = "received"
    if (r.type === "return") {
      const amount = r.items.reduce((a, l) => a + (l.unitRefund ?? 0) * (l.quantity ?? 0), 0)
      const pay = await Payment.findOne({ sellerOrderIds: r.sellerOrderId, status: "success" }).session(s)
      const so = await SellerOrder.findById(r.sellerOrderId).session(s)
      const [refund] = await Refund.create([{ reference: await nextNumber("RFD", s), sellerOrderId: r.sellerOrderId, orderId: so?.orderId, buyerOrgId: r.buyerOrgId, sellerOrgId: r.sellerOrgId, paymentId: pay?._id, amount, reason: `Return ${r.number}`, source: "return", status: "approved", approvedBy: { id: ctx.userId, name: ctx.name } }], { session: s })
      r.refundId = refund._id
      if (so) { so.status = "returned"; await so.save({ session: s }); await OrderEvent.create([{ sellerOrderId: so._id, orderId: so.orderId, status: "returned", note: `Return ${r.number} received; refund ${toMajor(amount)} raised`, actor: { id: ctx.userId, name: ctx.name, side: "seller" } }], { session: s }) }
    }
    await r.save({ session: s })
    await appendAudit({ actor: actorOf(ctx), action: "return.received", entity: { type: "return", id, label: r.number }, changes: body.inspection.map((i) => ({ field: `inspection.${i.orderItemId}`, from: null, to: `${i.quantity} ${i.condition}` })), ip: ctx.ip }, s)
    return r
  })
  return returnDTO(out)
}

export async function markReplaced(ctx: Ctx, id: string) {
  const r = await ReturnRequest.findOne({ _id: id, sellerOrgId: ctx.orgId })
  if (!r) throw notFound("Return")
  if (r.type !== "replacement" || r.status !== "received") throw invalidState("Only received replacement requests can be completed")
  r.status = "replaced"
  await r.save()
  return returnDTO(r)
}

/* ------------------------------- Disputes ------------------------------- */
export async function createDispute(ctx: Ctx, body: { orderId: string; subject: string; description: string; attachmentIds: string[] }) {
  await assertOwnFiles(ctx, body.attachmentIds)
  const so = await SellerOrder.findOne({ _id: body.orderId, buyerOrgId: ctx.orgId })
  if (!so) throw notFound("Order")
  // Disputes are about goods that left the warehouse; before that the buyer cancels (or requests cancellation).
  if (!["partially_fulfilled", "shipped", "delivered", "completed", "returned"].includes(so.status)) throw invalidState("Disputes can be raised once goods have shipped. Cancel the order instead.")
  if (await Dispute.exists({ sellerOrderId: so._id, status: { $in: ["open", "under_review", "escalated"] } })) throw new AppError("CONFLICT", "A dispute is already open for this order")
  const d = await Dispute.create({ number: await nextNumber("DSP"), sellerOrderId: so._id, order: { id: so._id, number: so.number }, buyerOrgId: so.buyerOrgId, sellerOrgId: so.sellerOrgId, buyer: { id: so.buyerOrgId, name: so.buyer?.name }, supplier: { id: so.sellerOrgId, name: so.seller?.name }, subject: body.subject, description: body.description, attachmentIds: body.attachmentIds, slaDueAt: new Date(Date.now() + 3 * 864e5), orderStatusBefore: so.status, messages: [{ author: ctx.name, authorId: ctx.userId, side: "buyer", message: body.description }] })
  await shareFiles(body.attachmentIds, String(so.sellerOrgId), ctx.orgId)
  so.status = "disputed"
  await so.save()
  await OrderEvent.create({ sellerOrderId: so._id, orderId: so.orderId, status: "disputed", note: body.subject, actor: { id: ctx.userId, name: ctx.name, side: "buyer" } })
  await notifyOrg(String(so.sellerOrgId), { event: "order.updated", title: `Dispute opened: ${d.number}`, body: body.subject, link: `/orders/disputes/${d._id}` }, "orders:read").catch(() => undefined)
  return disputeDTO(d, "buyer")
}

export async function disputeMessage(ctx: Ctx, d: Dsp, side: "buyer" | "seller" | "admin", message: string) {
  if (["resolved", "closed"].includes(d.status)) throw invalidState("Dispute is closed")
  d.messages.push({ author: ctx.name, authorId: ctx.userId, side, message, createdAt: new Date() })
  if (side === "seller" && d.status === "open") d.status = "under_review"
  await d.save()
  const notifyTarget = side === "buyer" ? String(d.sellerOrgId) : String(d.buyerOrgId)
  await notifyOrg(notifyTarget, { event: "order.updated", title: `New message on ${d.number}`, body: message.slice(0, 140) }).catch(() => undefined)
  return disputeDTO(d, side)
}

export async function escalateDispute(ctx: Ctx, d: Dsp, side: "buyer" | "seller") {
  if (!["open", "under_review"].includes(d.status)) throw invalidState("Dispute cannot be escalated")
  d.status = "escalated"
  d.messages.push({ author: ctx.name, authorId: ctx.userId, side, message: "Escalated to KM Pharma", createdAt: new Date() })
  await d.save()
  await notifyAdmins({ event: "order.updated", title: `Dispute escalated: ${d.number}`, body: d.subject, link: `/orders/disputes/${d._id}` }, "disputes:resolve").catch(() => undefined)
  return disputeDTO(d, side)
}

/** Admin (or seller for non-escalated) resolution; refunds are raised as approved Refund records, never paid inline. */
export async function resolveDispute(ctx: Ctx, d: Dsp, side: "seller" | "admin", body: { resolutionType: "refund" | "replacement" | "no_action" | "partial_refund"; resolution: string; refundAmount?: number }) {
  if (["resolved", "closed"].includes(d.status)) throw invalidState("Dispute already resolved")
  if (side === "seller" && d.status === "escalated") throw forbidden("Escalated disputes are resolved by KM Pharma")
  await withTransaction(async (s) => {
    const so = await SellerOrder.findById(d.sellerOrderId).session(s)
    if (!so) throw notFound("Order")
    if (body.resolutionType === "refund" || body.resolutionType === "partial_refund") {
      const amount = body.resolutionType === "refund" ? so.total : body.refundAmount ?? 0
      const refunded = await Refund.aggregate([{ $match: { sellerOrderId: so._id, status: { $nin: ["rejected", "failed"] } } }, { $group: { _id: null, t: { $sum: "$amount" } } }]).session(s)
      if (amount <= 0 || amount + (refunded[0]?.t ?? 0) > so.total) throw new AppError("VALIDATION_ERROR", "Refund exceeds the order total less prior refunds")
      const pay = await Payment.findOne({ sellerOrderIds: so._id, status: "success" }).session(s)
      await Refund.create([{ reference: await nextNumber("RFD", s), sellerOrderId: so._id, orderId: so.orderId, buyerOrgId: so.buyerOrgId, sellerOrgId: so.sellerOrgId, paymentId: pay?._id, amount, reason: `Dispute ${d.number}: ${body.resolution}`, source: "dispute", status: "approved", approvedBy: { id: ctx.userId, name: ctx.name } }], { session: s })
      d.refundAmount = amount
    }
    d.status = "resolved"
    d.resolution = body.resolution
    d.resolutionType = body.resolutionType
    d.messages.push({ author: ctx.name, authorId: ctx.userId, side, message: `Resolved: ${body.resolution}`, createdAt: new Date() })
    await d.save({ session: s })
    // Return the order to where it was before the dispute (never invent a shipped/delivered state).
    if (so.status === "disputed") { so.status = (d.orderStatusBefore ?? (so.deliveredAt ? "delivered" : "shipped")) as typeof so.status; await so.save({ session: s }) }
    await appendAudit({ actor: actorOf(ctx), action: "dispute.resolved", entity: { type: "dispute", id: String(d._id), label: d.number }, reason: body.resolution, changes: [{ field: "resolutionType", from: null, to: body.resolutionType }], ip: ctx.ip }, s)
  })
  for (const org of [d.buyerOrgId, d.sellerOrgId]) await notifyOrg(String(org), { event: "order.updated", title: `Dispute ${d.number} resolved`, body: body.resolution }).catch(() => undefined)
  return disputeDTO(d, side)
}
