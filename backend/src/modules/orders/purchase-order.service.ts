import { AppError, forbidden, invalidState, notFound } from "../../lib/errors.js"
import { toMajor } from "../../lib/money.js"
import { withTransaction } from "../../lib/mongo.js"
import { paginate, type ListSpec } from "../../lib/query.js"
import { actorOf, type Ctx } from "../../middleware/context.js"
import { appendAudit } from "../audit/audit.model.js"
import { nextNumber } from "../common/counter.model.js"
import { Branch, Organization } from "../identity/models.js"
import { notifyUsers } from "../notifications/notify.js"
import { quoteItems } from "../pricing/quote.service.js"
import { cancelUnapprovedOrder, createCheckout, placeOrder, releaseApprovedOrder, type PlaceBody } from "./checkout.service.js"
import { ApprovalRule, Cart, PurchaseOrder, SellerOrder } from "./order.models.js"

type PO = InstanceType<typeof PurchaseOrder>

export async function poDTO(po: PO, ctx: Ctx) {
  const [branch, orders] = await Promise.all([
    Branch.findById(po.branchId).select("name").lean(),
    po.orderId ? SellerOrder.find({ orderId: po.orderId }).select("number status seller").lean() : [],
  ])
  const suppliers = [...new Map(po.items.map((i) => [String(i.supplierId), { id: String(i.supplierId), name: i.supplierName ?? "" }])).values()]
  const current = po.approvals.find((a) => !a.decision)
  return {
    id: String(po._id), number: po.number, version: po.version, branch: { id: String(po.branchId), name: branch?.name ?? "" }, source: po.source,
    items: po.items.map((i) => ({ id: String(i._id), productId: String(i.productId), productName: i.productName, supplierId: String(i.supplierId), supplierName: i.supplierName, quantity: i.quantity, unitPrice: toMajor(i.unitPrice), taxRate: i.taxRate, total: toMajor(i.total), receivedQty: i.receivedQty })),
    suppliers, subtotal: toMajor(po.subtotal), tax: toMajor(po.tax), total: toMajor(po.total), currency: po.currency, status: po.status,
    requiredBy: po.requiredBy, notes: po.notes, requestedBy: po.requestedBy,
    approvals: po.approvals.map((a) => ({ level: a.level, approver: a.approver ?? { id: "", name: "Pending" }, decision: a.decision, comment: a.comment, decidedAt: a.decidedAt })),
    pendingWithMe: po.status === "pending_approval" && !!current?.approverIds?.includes(ctx.userId),
    amendments: po.amendments, orders: orders.map((o) => ({ id: String(o._id), number: o.number, supplierName: o.seller?.name ?? "", status: o.status })),
    goodsReceipts: [], createdAt: po.createdAt,
  }
}

const LIST: ListSpec = {
  search: ["number", "items.productName", "items.supplierName"], sort: { createdAt: "createdAt", total: "total", number: "number" }, defaultSort: "-createdAt",
  filters: { status: { path: "status" }, source: { path: "source" }, branchId: { path: "branchId", type: "id" }, supplierId: { path: "items.supplierId", type: "id" } }, dateField: "createdAt",
}

export async function listPOs(ctx: Ctx, q: Record<string, unknown>) {
  const scope: Record<string, unknown> = { buyerOrgId: ctx.orgId, ...(ctx.branchIds.length ? { branchId: { $in: ctx.branchIds } } : {}) }
  if (q.pendingWithMe === "true") Object.assign(scope, { status: "pending_approval", approvals: { $elemMatch: { approverIds: ctx.userId, decision: null } } })
  const { items, meta } = await paginate(PurchaseOrder, q, LIST, scope)
  return { items: await Promise.all(items.map((p) => poDTO(p, ctx))), meta }
}

export async function getPO(ctx: Ctx, id: string) {
  const po = await PurchaseOrder.findOne({ _id: id, buyerOrgId: ctx.orgId, ...(ctx.branchIds.length ? { branchId: { $in: ctx.branchIds } } : {}) })
  if (!po) throw notFound("Purchase order")
  return po
}

/** Prices PO lines with the same engine as checkout (prices are never accepted from the client). */
async function priceLines(ctx: Ctx, items: { productId: string; variantId?: string; quantity: number }[]) {
  const buyer = await Organization.findById(ctx.orgId)
  const { groups, issues } = await quoteItems(buyer, items)
  if (issues.length) throw new AppError("NOT_ELIGIBLE", issues[0].message)
  const lines = groups.flatMap((g) => g.lines.map((l) => ({ productId: l.productId, variantId: l.variantId, productName: l.product.name, supplierId: g.seller._id, supplierName: g.seller.legalName, quantity: l.quantity, unitPrice: l.unitPrice, taxRate: l.taxRate, tax: l.tax, total: l.total, _sub: l.total - l.tax, _issues: l.issues })))
  const blocking = lines.flatMap((l) => l._issues.filter((m) => !/stock/i.test(m)).map((m) => `${l.productName}: ${m}`))
  if (blocking.length) throw new AppError("NOT_ELIGIBLE", blocking[0])
  return { items: lines.map(({ _sub, _issues, ...l }) => l), subtotal: lines.reduce((s, l) => s + l._sub, 0), tax: lines.reduce((s, l) => s + l.tax, 0), total: lines.reduce((s, l) => s + l.total, 0) }
}

export interface POInput { branchId: string; items: { productId: string; variantId?: string; quantity: number }[]; requiredBy?: Date; notes?: string }

export async function createPO(ctx: Ctx, body: POInput, source: "manual" | "reorder" | "rfq" = "manual") {
  const branch = await Branch.findOne({ _id: body.branchId, orgId: ctx.orgId, status: "active" })
  if (!branch) throw notFound("Branch")
  if (ctx.branchIds.length && !ctx.branchIds.includes(body.branchId)) throw forbidden("You cannot raise POs for this branch")
  const priced = await priceLines(ctx, body.items)
  const po = await PurchaseOrder.create({ number: await nextNumber("PO"), buyerOrgId: ctx.orgId, branchId: branch._id, source, ...priced, requiredBy: body.requiredBy, notes: body.notes, requestedBy: { id: ctx.userId, name: ctx.name }, status: "draft" })
  await appendAudit({ actor: actorOf(ctx), action: "po.created", entity: { type: "purchase_order", id: String(po._id), label: po.number }, ip: ctx.ip })
  return po
}

export async function createPOFromCart(ctx: Ctx, body: { branchId: string; itemIds?: string[] }) {
  const cart = await Cart.findOne({ buyerOrgId: ctx.orgId })
  const items = (cart?.items ?? []).filter((i) => !body.itemIds?.length || body.itemIds.includes(String(i._id))).map((i) => ({ productId: String(i.productId), variantId: i.variantId ? String(i.variantId) : undefined, quantity: i.quantity }))
  if (!items.length) throw new AppError("BAD_REQUEST", "Your cart is empty")
  return createPO(ctx, { branchId: body.branchId, items })
}

export async function updatePO(ctx: Ctx, id: string, body: Partial<POInput>) {
  const po = await getPO(ctx, id)
  if (!["draft", "rejected"].includes(po.status)) throw invalidState("Only draft or rejected purchase orders can be edited")
  if (body.items) {
    const priced = await priceLines(ctx, body.items)
    po.set(priced)
    po.amendments.push({ version: po.version + 1, summary: `Lines updated (${body.items.length})`, by: ctx.name, createdAt: new Date() })
    po.version += 1
  }
  if (body.requiredBy) po.requiredBy = body.requiredBy
  if (body.notes !== undefined) po.notes = body.notes
  if (po.status === "rejected") po.status = "draft"
  await po.save()
  return po
}

export async function submitPO(ctx: Ctx, id: string) {
  const po = await getPO(ctx, id)
  if (po.status !== "draft") throw invalidState("Only drafts can be submitted")
  const buyer = await Organization.findById(ctx.orgId)
  const rules = buyer?.purchaseApproval?.enabled ? await ApprovalRule.find({ orgId: ctx.orgId, active: true }).sort({ minAmount: -1 }) : []
  const rule = rules.find((r) => po.total >= r.minAmount && (r.maxAmount == null || po.total <= r.maxAmount) && (!r.branchIds.length || r.branchIds.some((b) => String(b) === String(po.branchId))))
  if (rule) {
    po.approvals = rule.levels.map((lv) => ({ level: lv.level, approverIds: lv.approverUserIds.map(String).filter((u) => u !== ctx.userId) })) as never
    if (po.approvals.some((a) => !a.approverIds?.length)) throw invalidState("No eligible approver: requesters cannot approve their own purchase orders")
    po.status = "pending_approval"
  } else po.status = "approved"
  await po.save()
  await appendAudit({ actor: actorOf(ctx), action: "po.submitted", entity: { type: "purchase_order", id, label: po.number }, ip: ctx.ip })
  if (rule) await notifyUsers(po.approvals[0].approverIds ?? [], { event: "po.approval", title: `Approval needed: ${po.number}`, body: `NPR ${po.total / 100}`, link: `/account/purchase-orders/${po._id}` }).catch(() => undefined)
  return po
}

/** Multi-level approval: the current level's approver decides; segregation of duties enforced. */
export async function decidePO(ctx: Ctx, id: string, decision: "approved" | "rejected", comment?: string) {
  const out = await withTransaction(async (s) => {
    const po = await PurchaseOrder.findOne({ _id: id, buyerOrgId: ctx.orgId }).session(s)
    if (!po) throw notFound("Purchase order")
    if (po.status !== "pending_approval") throw invalidState("Purchase order is not awaiting approval")
    if (po.requestedBy?.id === ctx.userId) throw forbidden("You cannot approve your own purchase order")
    const level = po.approvals.find((a) => !a.decision)
    if (!level || !level.approverIds?.includes(ctx.userId)) throw forbidden("You are not an approver at the current level")
    level.decision = decision
    level.approver = { id: ctx.userId, name: ctx.name }
    level.comment = comment
    level.decidedAt = new Date()
    const done = decision === "rejected" || po.approvals.every((a) => a.decision === "approved")
    if (done) po.status = decision === "rejected" ? "rejected" : "approved"
    await po.save({ session: s })
    // Checkout-sourced POs already have held sub-orders: release or cancel them.
    if (done && po.source === "checkout") {
      if (po.status === "approved") { await releaseApprovedOrder(po._id, s); po.status = "sent"; await po.save({ session: s }) }
      else await cancelUnapprovedOrder(po._id, comment ?? "Rejected", s)
    }
    await appendAudit({ actor: actorOf(ctx), action: `po.${decision}`, entity: { type: "purchase_order", id, label: po.number }, reason: comment, ip: ctx.ip }, s)
    return { po, next: done ? null : po.approvals.find((a) => !a.decision) }
  })
  if (out.next?.approverIds?.length) await notifyUsers(out.next.approverIds, { event: "po.approval", title: `Approval needed: ${out.po.number}`, body: `Level ${out.next.level}`, link: `/account/purchase-orders/${id}` }).catch(() => undefined)
  if (out.po.requestedBy?.id) await notifyUsers([out.po.requestedBy.id], { event: "po.approval", title: `${out.po.number} ${out.po.status.replace("_", " ")}`, body: comment ?? "", link: out.po.checkoutId ? `/checkout/success?checkout=${out.po.checkoutId}` : `/account/purchase-orders/${id}` }).catch(() => undefined)
  return out.po
}

/** Sends an approved manual PO to suppliers: reserve stock (FEFO) and create sub-orders in one flow. */
export async function placePO(ctx: Ctx, id: string, body: Partial<PlaceBody> = {}) {
  const po = await getPO(ctx, id)
  if (po.status !== "approved") throw invalidState("Only approved purchase orders can be sent")
  if (po.source === "checkout") throw invalidState("This purchase order was already sent at checkout")
  const checkout = await createCheckout(ctx, { branchId: String(po.branchId), items: po.items.map((i) => ({ productId: String(i.productId), variantId: i.variantId ? String(i.variantId) : undefined, quantity: i.quantity! })) }, { raw: true }) as { _id: unknown }
  return placeOrder(ctx, String(checkout._id), { paymentMethod: body.paymentMethod ?? "bank_transfer", provider: body.provider, useCreditFor: body.useCreditFor ?? [], poReference: po.number, acceptTerms: true }, { approvedPoId: String(po._id) })
}

export async function cancelPO(ctx: Ctx, id: string, reason: string) {
  const po = await getPO(ctx, id)
  if (!["draft", "pending_approval", "approved", "rejected"].includes(po.status)) throw invalidState("Sent purchase orders are cancelled per supplier order")
  if (po.source === "checkout" && po.status === "pending_approval") await withTransaction((s) => cancelUnapprovedOrder(po._id, reason, s))
  po.status = "cancelled"
  po.cancelReason = reason
  await po.save()
  await appendAudit({ actor: actorOf(ctx), action: "po.cancelled", entity: { type: "purchase_order", id, label: po.number }, reason, ip: ctx.ip })
  return po
}

export async function closePO(ctx: Ctx, id: string) {
  const po = await getPO(ctx, id)
  if (!["sent", "accepted", "partially_received", "received"].includes(po.status)) throw invalidState("Purchase order cannot be closed yet")
  po.status = "closed"
  await po.save()
  return po
}
