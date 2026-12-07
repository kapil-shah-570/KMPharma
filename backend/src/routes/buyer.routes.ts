import { zHttpUrl } from "../lib/ssrf.js"
import { Router } from "express"
import { z } from "zod"
import { byOrg, crud } from "../lib/crud.js"
import { AppError, invalidState, notFound } from "../lib/errors.js"
import { created, ok } from "../lib/http.js"
import { toMajor } from "../lib/money.js"
import { oid, withTransaction } from "../lib/mongo.js"
import { paginate } from "../lib/query.js"
import { zAddress, zDate, zId, zMoney, zPhone, zText } from "../lib/validators.js"
import { authenticate, invalidateOrgPrincipals, requirePermission, requirePurchasingOrg, requireVerifiedOrg } from "../middleware/auth.js"
import { actorOf, ctxOf, orgOf } from "../middleware/context.js"
import { idempotent } from "../middleware/idempotency.js"
import { parse, validateBody } from "../middleware/validate.js"
import { appendAudit } from "../modules/audit/audit.model.js"
import { organizationDTO } from "../modules/auth/auth.service.js"
import { Product } from "../modules/catalog/catalog.models.js"
import { createDispute, createReturn, disputeDTO, disputeMessage, escalateDispute, returnDTO } from "../modules/commerce/aftersales.service.js"
import { BuyerStockItem, BuyerStockMovement, Dispute, Favourite, GoodsReceipt, ReturnRequest, Review } from "../modules/commerce/models.js"
import { nextNumber } from "../modules/common/counter.model.js"
import { CreditAccount, CreditNote, Invoice, Payment, Refund } from "../modules/finance/finance.models.js"
import { checkoutResult, payInvoice } from "../modules/finance/payments.service.js"
import { enrichFinance } from "../modules/finance/finance.dto.js"
import { assertOwnFiles } from "../modules/files/files.service.js"
import { Branch, DeliveryAddress, Organization } from "../modules/identity/models.js"
import { licensesRouter, teamRouter } from "../modules/identity/team.service.js"
import { notifyAdmins, notifyOrg } from "../modules/notifications/notify.js"
import * as cart from "../modules/orders/cart.service.js"
import * as checkout from "../modules/orders/checkout.service.js"
import { logoMap, supplierSummary } from "../modules/orders/dto.js"
import { ApprovalRule, PurchaseOrder, SellerOrder } from "../modules/orders/order.models.js"
import * as orders from "../modules/orders/order.service.js"
import * as po from "../modules/orders/purchase-order.service.js"
import { buyerRfqRouter } from "../modules/rfq/rfq.routes.js"
import { conversationsRouter, ticketsRouter } from "../modules/support/support.routes.js"
import { reportsRouter } from "../modules/reports/reports.routes.js"

export const buyerRouter = Router()
buyerRouter.use(authenticate("buyer"))

const qty = z.number().int().min(1).max(100_000)
const line = z.object({ productId: zId, variantId: zId.optional(), quantity: qty })

/* ------------------------------- Organization ------------------------------- */
buyerRouter.get("/organization", async (req, res) => ok(res, await organizationDTO(orgOf(req))))
buyerRouter.patch("/organization", requirePermission("org:manage"), async (req, res) => {
  const ctx = ctxOf(req)
  const b = parse(z.object({ about: zText(2000).optional(), website: zHttpUrl.optional(), phone: zPhone.optional(), logoFileId: zId.optional(), contactPerson: z.object({ name: z.string().max(120), designation: z.string().max(80).optional(), email: z.string().email().optional(), phone: zPhone.optional() }).optional(), address: zAddress.optional() }), req.body)
  const org = await Organization.findById(ctx.orgId)
  if (!org) throw notFound("Organization")
  // Legal identity (name, registration, PAN) changes require re-verification through support; not editable here.
  if (b.address && org.status === "verified") throw new AppError("FORBIDDEN", "Changing the registered address requires re-verification. Contact support.")
  // The logo is served through a signed URL, so it must be the organization's own uploaded logo.
  if (b.logoFileId) await assertOwnFiles(ctx, [b.logoFileId], ["logo"])
  org.set(b)
  await org.save()
  await appendAudit({ actor: actorOf(ctx), action: "organization.updated", entity: { type: "organization", id: String(org._id), label: org.legalName }, changes: Object.keys(b).map((k) => ({ field: k, from: null, to: "updated" })), ip: ctx.ip })
  ok(res, await organizationDTO(String(org._id)))
})
buyerRouter.post("/organization/submit-verification", requirePermission("org:manage"), async (req, res) => {
  const ctx = ctxOf(req)
  const org = await Organization.findById(ctx.orgId)
  if (!org) throw notFound("Organization")
  if (!["draft", "documents_requested", "rejected", "expired", "pending"].includes(org.status)) throw invalidState(`Organization is ${org.status}`)
  const { License } = await import("../modules/identity/models.js")
  if (!(await License.exists({ orgId: org._id, status: { $in: ["pending", "verified"] } }))) throw new AppError("VALIDATION_ERROR", "Upload at least one license before submitting")
  org.status = "pending"
  await org.save()
  await invalidateOrgPrincipals(String(org._id))
  await notifyAdmins({ event: "org.status", title: `Buyer verification requested: ${org.legalName}`, body: org.type, link: `/buyers/${org._id}` }, "buyers:verify").catch(() => undefined)
  ok(res, await organizationDTO(String(org._id)))
})
buyerRouter.use("/organization/licenses", licensesRouter("buyer", "org:manage"))

buyerRouter.use("/branches", crud({
  model: Branch, entity: "Branch", read: "dashboard:read", write: "org:manage", scope: byOrg(), stamp: byOrg(), remove: "soft",
  list: { search: ["name", "code"], filters: { status: { path: "status" } }, sort: { name: "name", createdAt: "createdAt" } },
  create: z.object({ name: z.string().trim().min(2).max(120), code: z.string().trim().min(1).max(20), address: zAddress, phone: zPhone.optional(), email: z.string().email().optional(), licenseNumber: z.string().max(60).optional(), isDefault: z.boolean().optional() }),
  update: z.object({ name: z.string().trim().min(2).max(120).optional(), address: zAddress.optional(), phone: zPhone.optional(), email: z.string().email().optional(), licenseNumber: z.string().max(60).optional(), isDefault: z.boolean().optional(), status: z.enum(["active", "inactive"]).optional() }),
  beforeCreate: async (ctx, d) => { if (d.isDefault) await Branch.updateMany({ orgId: ctx.orgId }, { isDefault: false }); return d },
  beforeUpdate: async (ctx, d) => { if (d.isDefault) await Branch.updateMany({ orgId: ctx.orgId }, { isDefault: false }); return d },
}))

buyerRouter.use("/addresses", crud({
  model: DeliveryAddress, entity: "Delivery address", read: "dashboard:read", write: "org:manage", scope: byOrg(), stamp: byOrg(), remove: true,
  list: { search: ["label", "city"], filters: { branchId: { path: "branchId", type: "id" } } },
  create: zAddress.extend({ branchId: zId, label: z.string().trim().min(2).max(60), contactName: z.string().trim().min(2).max(120), contactPhone: zPhone, isDefault: z.boolean().optional() }),
  update: zAddress.partial().extend({ label: z.string().trim().min(2).max(60).optional(), contactName: z.string().trim().min(2).max(120).optional(), contactPhone: zPhone.optional(), isDefault: z.boolean().optional() }),
  beforeCreate: async (ctx, d) => {
    if (!(await Branch.exists({ _id: d.branchId, orgId: ctx.orgId }))) throw notFound("Branch")
    if (d.isDefault) await DeliveryAddress.updateMany({ orgId: ctx.orgId, branchId: d.branchId }, { isDefault: false })
    return d
  },
}))

const approvalLevel = z.object({ level: z.number().int().min(1).max(5), approverIds: z.array(zId).min(1).max(20).optional(), approverUserIds: z.array(zId).min(1).max(20).optional() }).refine((l) => l.approverIds || l.approverUserIds, "Select approvers")
const approvalRuleSchema = z.object({ name: z.string().trim().min(2).max(120), minAmount: zMoney, maxAmount: zMoney.optional(), branchIds: z.array(zId).max(100).default([]), appliesTo: z.array(z.enum(["all", "controlled", "narcotic", "new_supplier"])).default(["all"]), levels: z.array(approvalLevel).min(1).max(5), active: z.boolean().default(true) })
async function normalizeRule(_ctx: unknown, d: Record<string, unknown> & { levels?: { level: number; approverIds?: string[]; approverUserIds?: string[] }[]; appliesTo?: string[] }) {
  const out: Record<string, unknown> = { ...d }
  if (d.levels) out.levels = d.levels.map((l) => ({ level: l.level, approverUserIds: l.approverUserIds ?? l.approverIds }))
  if (d.appliesTo) { out.regulatedOnly = !d.appliesTo.includes("all") && d.appliesTo.some((a) => a === "controlled" || a === "narcotic"); delete out.appliesTo }
  return out as never
}
/** Approvers on create AND update must be members of the buyer's own organization. */
async function assertApprovers(orgId: string | undefined, levels: { approverUserIds: string[] }[]) {
  const { Member } = await import("../modules/identity/models.js")
  const ids = levels.flatMap((l) => l.approverUserIds)
  if ((await Member.countDocuments({ userId: { $in: ids }, orgId })) !== new Set(ids).size) throw new AppError("VALIDATION_ERROR", "Approvers must be members of your organization")
}
buyerRouter.use("/approval-rules", crud({
  model: ApprovalRule, entity: "Approval rule", read: "po:read", write: "org:manage", scope: byOrg(), stamp: byOrg(), remove: true,
  list: { search: ["name"], filters: { active: { path: "active", type: "bool" } } },
  create: approvalRuleSchema,
  update: approvalRuleSchema.partial(),
  toDTO: (r) => ({ ...(r.toJSON() as object), appliesTo: r.regulatedOnly ? ["controlled", "narcotic"] : ["all"], levels: r.levels.map((l: { level: number; approverUserIds: unknown[] }) => ({ level: l.level, approverIds: l.approverUserIds.map(String) })) }),
  beforeUpdate: async (ctx, d) => {
    d = await normalizeRule(ctx, d)
    if (d.levels) await assertApprovers(ctx.orgId, d.levels)
    return d
  },
  beforeCreate: async (ctx, d) => {
    d = await normalizeRule(ctx, d)
    await assertApprovers(ctx.orgId, d.levels)
    await Organization.updateOne({ _id: ctx.orgId }, { "purchaseApproval.enabled": true })
    return d
  },
}))

buyerRouter.use("/employees", teamRouter("buyer", "employees:manage"))

/* ------------------------------- Cart, quote, checkout ------------------------------- */
buyerRouter.get("/cart", async (req, res) => ok(res, await cart.cartDTO(ctxOf(req))))
buyerRouter.post("/cart/items", requirePermission("purchase:create"), validateBody(line), async (req, res) => ok(res, await cart.addItem(ctxOf(req), req.body)))
buyerRouter.post("/cart/items/bulk", requirePermission("purchase:create"), validateBody(z.object({ items: z.array(line).min(1).max(200) })), async (req, res) => ok(res, await cart.addBulk(ctxOf(req), req.body.items)))
buyerRouter.patch("/cart/items/:id", requirePermission("purchase:create"), validateBody(z.object({ quantity: qty })), async (req, res) => ok(res, await cart.updateItem(ctxOf(req), String(req.params.id), req.body.quantity)))
buyerRouter.delete("/cart/items/:id", requirePermission("purchase:create"), async (req, res) => ok(res, await cart.removeItem(ctxOf(req), String(req.params.id))))
buyerRouter.delete("/cart", requirePermission("purchase:create"), async (req, res) => ok(res, await cart.clearCart(ctxOf(req))))
/** Multi-line quote ({items}) or the single-product PriceQuote used on product pages ({productId, quantity}). */
buyerRouter.post("/pricing/quote", validateBody(z.union([z.object({ items: z.array(line).min(1).max(200) }), line])), async (req, res) => {
  if ("items" in req.body) return ok(res, await cart.quote(ctxOf(req), req.body.items))
  const r = await cart.quote(ctxOf(req), [req.body])
  const l = r.groups[0]?.items[0]
  if (!l) throw new AppError("NOT_ELIGIBLE", r.issues[0]?.message ?? "Product is not available")
  ok(res, { productId: req.body.productId, variantId: req.body.variantId, quantity: l.quantity, currency: "NPR", unitBasePrice: l.unitPrice, unitPrice: l.unitPrice, priceSource: undefined, lineSubtotal: l.lineSubtotal, discounts: l.appliedOffers.map((label) => ({ label, amount: 0 })), freeQty: l.freeQty, taxRate: undefined, tax: l.tax, total: l.total, moqMet: l.quantity >= l.minOrderQty, availableQty: l.availableQty, warnings: l.issues })
})

buyerRouter.post("/checkout", requirePermission("purchase:create"), requirePurchasingOrg, validateBody(z.object({ branchId: zId.optional(), itemIds: z.array(zId).max(200).optional() })), async (req, res) => created(res, await checkout.createCheckout(ctxOf(req), req.body)))
buyerRouter.get("/checkout/:id", requirePermission("purchase:create"), async (req, res) => ok(res, await checkout.getCheckout(ctxOf(req), String(req.params.id))))
buyerRouter.get("/checkout/:id/result", async (req, res) => ok(res, await checkoutResult(ctxOf(req), String(req.params.id))))
buyerRouter.patch("/checkout/:id", requirePermission("purchase:create"), validateBody(z.object({ branchId: zId.optional(), addressId: zId.optional(), shipping: z.array(z.object({ supplierId: zId, optionId: z.string().max(30) })).max(50).optional(), notes: z.array(z.object({ supplierId: zId, notes: zText(1000) })).max(50).optional() })), async (req, res) => ok(res, await checkout.updateCheckout(ctxOf(req), String(req.params.id), req.body)))
buyerRouter.post("/checkout/:id/place", requirePermission("purchase:create"), requirePurchasingOrg, idempotent(false),
  validateBody(z.object({ paymentMethod: z.enum(["gateway", "bank_transfer", "credit", "cash_on_delivery", "cheque"]), provider: z.enum(["esewa", "khalti"]).optional(), useCreditFor: z.array(zId).max(50).default([]), poReference: z.string().trim().max(60).optional(), acceptTerms: z.literal(true) })),
  async (req, res) => ok(res, await checkout.placeOrder(ctxOf(req), String(req.params.id), req.body)))
buyerRouter.post("/checkout/:id/cancel", async (req, res) => ok(res, await checkout.cancelCheckout(ctxOf(req), String(req.params.id))))

/* ------------------------------- Orders ------------------------------- */
buyerRouter.get("/orders", requirePermission("orders:read"), async (req, res) => { const r = await orders.listBuyerOrders(ctxOf(req), req.query as Record<string, unknown>); ok(res, r.items, r.meta) })
buyerRouter.get("/orders/:id", requirePermission("orders:read"), async (req, res) => ok(res, await orders.buyerOrderDTO(await orders.buyerOrder(ctxOf(req), String(req.params.id)))))
buyerRouter.post("/orders/:id/cancel", requirePermission("orders:manage"), validateBody(z.object({ reason: z.string().trim().min(3).max(1000) })), async (req, res) => ok(res, await orders.buyerCancel(ctxOf(req), String(req.params.id), req.body.reason)))
buyerRouter.post("/orders/:id/confirm-delivery", requirePermission("grn:create"), validateBody(z.object({ shipmentId: zId.optional() })), async (req, res) => ok(res, await orders.buyerConfirmDelivery(ctxOf(req), String(req.params.id), req.body.shipmentId)))
/** Live tracking for one shipment (positions are also pushed over the socket as "shipment:location"). */
buyerRouter.get("/shipments/:id/tracking", requirePermission("orders:read"), async (req, res) => {
  const { buyerTracking } = await import("../modules/orders/shipment.service.js")
  ok(res, await buyerTracking(ctxOf(req), String(req.params.id)))
})
buyerRouter.get("/orders/:id/pdf", requirePermission("orders:read"), async (req, res) => {
  const { orderPdf } = await import("../modules/documents/pdf.js")
  await orderPdf(res, await orders.buyerOrder(ctxOf(req), String(req.params.id)))
})

/* ------------------------------- Purchase orders & GRN ------------------------------- */
const poInput = z.object({ branchId: zId, items: z.array(line).min(1).max(200), requiredBy: zDate.optional(), notes: zText(2000).optional() })
buyerRouter.get("/purchase-orders", requirePermission("po:read"), async (req, res) => { const r = await po.listPOs(ctxOf(req), req.query as Record<string, unknown>); ok(res, r.items, r.meta) })
buyerRouter.get("/purchase-orders/:id", requirePermission("po:read"), async (req, res) => ok(res, await po.poDTO(await po.getPO(ctxOf(req), String(req.params.id)), ctxOf(req))))
buyerRouter.post("/purchase-orders", requirePermission("po:create"), validateBody(poInput), async (req, res) => created(res, await po.poDTO(await po.createPO(ctxOf(req), req.body), ctxOf(req))))
buyerRouter.post("/purchase-orders/from-cart", requirePermission("po:create"), validateBody(z.object({ branchId: zId, itemIds: z.array(zId).max(200).optional() })), async (req, res) => created(res, await po.poDTO(await po.createPOFromCart(ctxOf(req), req.body), ctxOf(req))))
buyerRouter.patch("/purchase-orders/:id", requirePermission("po:create"), validateBody(poInput.partial()), async (req, res) => ok(res, await po.poDTO(await po.updatePO(ctxOf(req), String(req.params.id), req.body), ctxOf(req))))
buyerRouter.post("/purchase-orders/:id/submit", requirePermission("po:create"), async (req, res) => ok(res, await po.poDTO(await po.submitPO(ctxOf(req), String(req.params.id)), ctxOf(req))))
buyerRouter.post("/purchase-orders/:id/approve", requirePermission("po:approve"), validateBody(z.object({ comment: zText(1000).optional() })), async (req, res) => ok(res, await po.poDTO(await po.decidePO(ctxOf(req), String(req.params.id), "approved", req.body.comment), ctxOf(req))))
buyerRouter.post("/purchase-orders/:id/reject", requirePermission("po:approve"), validateBody(z.object({ comment: z.string().trim().min(3).max(1000) })), async (req, res) => ok(res, await po.poDTO(await po.decidePO(ctxOf(req), String(req.params.id), "rejected", req.body.comment), ctxOf(req))))
buyerRouter.post("/purchase-orders/:id/place", requirePermission("po:create"), requirePurchasingOrg, idempotent(false), validateBody(z.object({ paymentMethod: z.enum(["gateway", "bank_transfer", "credit", "cash_on_delivery", "cheque"]).optional(), provider: z.enum(["esewa", "khalti"]).optional(), useCreditFor: z.array(zId).max(50).optional() })), async (req, res) => ok(res, await po.placePO(ctxOf(req), String(req.params.id), req.body)))
buyerRouter.post("/purchase-orders/:id/cancel", requirePermission("po:create"), validateBody(z.object({ reason: z.string().trim().min(3).max(1000) })), async (req, res) => ok(res, await po.poDTO(await po.cancelPO(ctxOf(req), String(req.params.id), req.body.reason), ctxOf(req))))
buyerRouter.post("/purchase-orders/:id/close", requirePermission("po:create"), async (req, res) => ok(res, await po.poDTO(await po.closePO(ctxOf(req), String(req.params.id)), ctxOf(req))))
buyerRouter.get("/purchase-orders/:id/pdf", requirePermission("po:read"), async (req, res) => {
  const { poPdf } = await import("../modules/documents/pdf.js")
  await poPdf(res, await po.getPO(ctxOf(req), String(req.params.id)))
})

/** GRN: records received/accepted quantities per batch, adds accepted stock to branch inventory, three-way matches the invoice. */
buyerRouter.get("/goods-receipts", requirePermission("po:read"), async (req, res) => {
  const { items, meta } = await paginate(GoodsReceipt, req.query as Record<string, unknown>, { search: ["number", "items.productName"], filters: { branchId: { path: "branchId", type: "id" }, orderId: { path: "sellerOrderId", type: "id" } }, dateField: "receivedAt" }, { buyerOrgId: ctxOf(req).orgId })
  ok(res, items, meta)
})
buyerRouter.post("/goods-receipts", requirePermission("grn:create"), validateBody(z.object({
  orderId: zId, shipmentId: zId.optional(), notes: zText(2000).optional(),
  items: z.array(z.object({ orderItemId: zId, batchNumber: z.string().trim().min(1).max(60), expiresAt: zDate.optional(), receivedQty: z.number().int().min(0), acceptedQty: z.number().int().min(0), rejectionReason: zText(500).optional() })).min(1).max(200),
})), async (req, res) => {
  const ctx = ctxOf(req)
  const grn = await withTransaction(async (s) => {
    const so = await SellerOrder.findOne({ _id: req.body.orderId, buyerOrgId: ctx.orgId }).session(s)
    if (!so) throw notFound("Order")
    if (!["shipped", "partially_fulfilled", "delivered", "completed"].includes(so.status)) throw invalidState("Nothing has been shipped on this order yet")
    if (ctx.branchIds.length && !ctx.branchIds.includes(String(so.branch?.id))) throw new AppError("FORBIDDEN", "Not your branch")
    const discrepancies: { productName: string; field: string; expected: number; actual: number }[] = []
    const lines = []
    for (const l of req.body.items as { orderItemId: string; batchNumber: string; expiresAt?: Date; receivedQty: number; acceptedQty: number; rejectionReason?: string }[]) {
      const it = so.items.id(l.orderItemId)
      if (!it) throw notFound("Order item")
      if (l.acceptedQty > l.receivedQty) throw new AppError("VALIDATION_ERROR", "Accepted quantity cannot exceed received quantity")
      if (it.receivedQty + l.receivedQty > it.fulfilledQty) throw new AppError("VALIDATION_ERROR", `${it.product?.name}: more received than shipped (${it.fulfilledQty})`)
      it.receivedQty += l.receivedQty
      if (l.acceptedQty < l.receivedQty) discrepancies.push({ productName: it.product?.name ?? "", field: "quantity", expected: l.receivedQty, actual: l.acceptedQty })
      if (it.receivedQty < it.fulfilledQty) discrepancies.push({ productName: it.product?.name ?? "", field: "quantity", expected: it.fulfilledQty, actual: it.receivedQty })
      lines.push({ orderItemId: it._id, productId: it.productId, productName: it.product?.name, batchNumber: l.batchNumber, expiresAt: l.expiresAt, receivedQty: l.receivedQty, acceptedQty: l.acceptedQty, rejectedQty: l.receivedQty - l.acceptedQty, rejectionReason: l.rejectionReason })
      if (l.acceptedQty > 0) {
        const unitCost = Math.round(it.total / Math.max(1, it.quantity + it.freeQty))
        const item = await BuyerStockItem.findOneAndUpdate({ orgId: ctx.orgId, branchId: so.branch?.id, productId: it.productId, batchNumber: l.batchNumber }, { $inc: { quantity: l.acceptedQty }, $setOnInsert: { productName: it.product?.name, expiresAt: l.expiresAt, unitCost, supplierId: so.sellerOrgId } }, { upsert: true, new: true, session: s })
        await BuyerStockMovement.create([{ orgId: ctx.orgId, itemId: item._id, branchId: so.branch?.id, productName: it.product?.name, batchNumber: l.batchNumber, type: "receipt", quantity: l.acceptedQty, balanceAfter: item.quantity, reference: so.number, performedBy: { id: ctx.userId, name: ctx.name } }], { session: s })
      }
    }
    await so.save({ session: s })
    if (so.purchaseOrderId) {
      const p = await PurchaseOrder.findById(so.purchaseOrderId).session(s)
      if (p) {
        for (const l of lines) { const pi = p.items.find((x) => String(x.productId) === String(l.productId) && String(x.supplierId) === String(so.sellerOrgId)); if (pi) pi.receivedQty += l.acceptedQty }
        p.status = p.items.every((x) => x.receivedQty >= (x.quantity ?? 0)) ? "received" : "partially_received"
        await p.save({ session: s })
      }
    }
    const inv = so.invoiceId ? await Invoice.findById(so.invoiceId).session(s) : null
    const [g] = await GoodsReceipt.create([{ number: await nextNumber("GRN", s), buyerOrgId: ctx.orgId, branchId: so.branch?.id, sellerOrderId: so._id, purchaseOrderId: so.purchaseOrderId, shipmentId: req.body.shipmentId, items: lines, notes: req.body.notes, receivedBy: { id: ctx.userId, name: ctx.name }, invoiceMatch: { status: inv ? (discrepancies.length ? "mismatch" : "matched") : "pending", discrepancies } }], { session: s })
    await appendAudit({ actor: actorOf(ctx), action: "grn.created", entity: { type: "goods_receipt", id: String(g._id), label: g.number }, ip: ctx.ip }, s)
    return g
  })
  if (grn.invoiceMatch?.status === "mismatch") await notifyOrg(String((await SellerOrder.findById(grn.sellerOrderId))?.sellerOrgId), { event: "order.updated", title: `Receiving discrepancy on ${grn.number}`, body: "The buyer reported quantity differences.", link: `/orders/${grn.sellerOrderId}` }, "orders:read").catch(() => undefined)
  created(res, grn)
})

/* ------------------------------- Buyer inventory ------------------------------- */
buyerRouter.get("/inventory/items", requirePermission("inventory:read"), async (req, res) => {
  const ctx = ctxOf(req)
  const q = req.query as Record<string, string>
  const scope: Record<string, unknown> = { orgId: ctx.orgId, ...(ctx.branchIds.length ? { branchId: { $in: ctx.branchIds.map(oid) } } : {}) }
  if (q.alert === "low_stock") scope.$expr = { $lte: ["$quantity", "$reorderLevel"] }
  if (q.alert === "expiring") scope.expiresAt = { $lte: new Date(Date.now() + 90 * 864e5), $gt: new Date() }
  if (q.alert === "expired") scope.expiresAt = { $lte: new Date() }
  const { items, meta } = await paginate(BuyerStockItem, q, { search: ["productName", "batchNumber"], filters: { branchId: { path: "branchId", type: "id" }, status: { path: "status" } }, sort: { expiresAt: "expiresAt", quantity: "quantity", productName: "productName" } }, scope)
  ok(res, items.map((i) => ({ ...(i.toJSON() as object), lowStock: i.quantity <= i.reorderLevel, daysToExpiry: i.expiresAt ? Math.floor((+i.expiresAt - Date.now()) / 864e5) : undefined })), meta)
})
buyerRouter.patch("/inventory/items/:id", requirePermission("inventory:write"), validateBody(z.object({ reorderLevel: z.number().int().min(0).max(1_000_000) })), async (req, res) => {
  const i = await BuyerStockItem.findOneAndUpdate({ _id: String(req.params.id), orgId: ctxOf(req).orgId }, { reorderLevel: req.body.reorderLevel }, { new: true })
  if (!i) throw notFound("Stock item")
  ok(res, i)
})
buyerRouter.get("/inventory/items/:id/purchase-history", requirePermission("inventory:read"), async (req, res) => {
  const i = await BuyerStockItem.findOne({ _id: String(req.params.id), orgId: ctxOf(req).orgId })
  if (!i) throw notFound("Stock item")
  const sos = await SellerOrder.find({ buyerOrgId: ctxOf(req).orgId, "items.productId": i.productId }).sort({ placedAt: -1 }).limit(20).lean()
  ok(res, sos.map((s) => { const it = s.items.find((x) => String(x.productId) === String(i.productId))!; return { orderId: String(s._id), number: s.number, supplierName: s.seller?.name, quantity: it.quantity, unitPrice: toMajor(it.unitPrice), placedAt: s.placedAt } }))
})
buyerRouter.get("/inventory/movements", requirePermission("inventory:read"), async (req, res) => {
  const { items, meta } = await paginate(BuyerStockMovement, req.query as Record<string, unknown>, { search: ["productName", "batchNumber", "reference"], filters: { type: { path: "type" }, itemId: { path: "itemId", type: "id" }, branchId: { path: "branchId", type: "id" } }, dateField: "createdAt" }, { orgId: ctxOf(req).orgId })
  ok(res, items, meta)
})
buyerRouter.post("/inventory/adjustments", requirePermission("inventory:write"), validateBody(z.object({ itemId: zId, type: z.enum(["dispense", "adjustment_in", "adjustment_out", "damaged", "expired_writeoff", "transfer_out", "return_to_supplier"]), quantity: z.number().int().min(1).max(1_000_000), reason: z.string().trim().min(3).max(500), toBranchId: zId.optional() })), async (req, res) => {
  const ctx = ctxOf(req)
  const b = req.body as { itemId: string; type: string; quantity: number; reason: string; toBranchId?: string }
  const out = await withTransaction(async (s) => {
    const inc = b.type === "adjustment_in" ? b.quantity : -b.quantity
    const item = await BuyerStockItem.findOneAndUpdate({ _id: b.itemId, orgId: ctx.orgId, ...(inc < 0 ? { quantity: { $gte: b.quantity } } : {}) }, { $inc: { quantity: inc } }, { new: true, session: s })
    if (!item) throw new AppError("INSUFFICIENT_STOCK", "Not enough stock for this adjustment")
    if (b.type === "dispense" && item.status !== "active") throw invalidState(`Cannot dispense ${item.status} stock`)
    if (b.type === "dispense" && item.expiresAt && item.expiresAt <= new Date()) throw invalidState("Cannot dispense expired stock")
    await BuyerStockMovement.create([{ orgId: ctx.orgId, itemId: item._id, branchId: item.branchId, productName: item.productName, batchNumber: item.batchNumber, type: b.type, quantity: inc, balanceAfter: item.quantity, reason: b.reason, performedBy: { id: ctx.userId, name: ctx.name } }], { session: s })
    if (b.type === "transfer_out" && b.toBranchId) {
      if (!(await Branch.exists({ _id: b.toBranchId, orgId: ctx.orgId }).session(s))) throw notFound("Branch")
      const to = await BuyerStockItem.findOneAndUpdate({ orgId: ctx.orgId, branchId: b.toBranchId, productId: item.productId, batchNumber: item.batchNumber }, { $inc: { quantity: b.quantity }, $setOnInsert: { productName: item.productName, expiresAt: item.expiresAt, unitCost: item.unitCost, supplierId: item.supplierId, status: item.status } }, { upsert: true, new: true, session: s })
      await BuyerStockMovement.create([{ orgId: ctx.orgId, itemId: to._id, branchId: to.branchId, productName: to.productName, batchNumber: to.batchNumber, type: "transfer_in", quantity: b.quantity, balanceAfter: to.quantity, reason: b.reason, performedBy: { id: ctx.userId, name: ctx.name } }], { session: s })
    }
    return item
  })
  ok(res, out)
})
buyerRouter.get("/inventory/summary", requirePermission("inventory:read"), async (req, res) => {
  const orgId = oid(orgOf(req))
  const now = new Date()
  const [agg] = await BuyerStockItem.aggregate([{ $match: { orgId } }, { $group: { _id: null, skus: { $sum: 1 }, units: { $sum: "$quantity" }, value: { $sum: { $multiply: ["$quantity", { $ifNull: ["$unitCost", 0] }] } }, lowStock: { $sum: { $cond: [{ $lte: ["$quantity", "$reorderLevel"] }, 1, 0] } }, expiring: { $sum: { $cond: [{ $and: [{ $gt: ["$expiresAt", now] }, { $lte: ["$expiresAt", new Date(+now + 90 * 864e5)] }] }, 1, 0] } }, expired: { $sum: { $cond: [{ $lte: ["$expiresAt", now] }, 1, 0] } } } }])
  ok(res, { skus: agg?.skus ?? 0, units: agg?.units ?? 0, value: toMajor(agg?.value ?? 0), lowStock: agg?.lowStock ?? 0, expiringSoon: agg?.expiring ?? 0, expired: agg?.expired ?? 0 })
})
buyerRouter.get("/reorder/suggestions", requirePermission("inventory:read"), async (req, res) => {
  const items = await BuyerStockItem.find({ orgId: ctxOf(req).orgId, status: "active", $expr: { $lte: ["$quantity", "$reorderLevel"] }, reorderLevel: { $gt: 0 } }).limit(200).lean()
  const products = await Product.find({ _id: { $in: items.map((i) => i.productId) }, status: "active" }).select("name slug orgId").lean()
  const byId = new Map(products.map((p) => [String(p._id), p]))
  const data = items.filter((i) => byId.has(String(i.productId))).map((i) => ({ id: String(i._id), product: { id: String(i.productId), name: i.productName, slug: byId.get(String(i.productId))!.slug }, branchId: String(i.branchId), currentQty: i.quantity, reorderLevel: i.reorderLevel, suggestedQty: Math.max(i.reorderLevel * 2 - i.quantity, 1), supplierId: String(byId.get(String(i.productId))!.orgId) }))
  ok(res, data, { page: 1, limit: data.length, total: data.length, totalPages: 1 })
})

/* ------------------------------- Finance ------------------------------- */
const finScope = (field = "buyerOrgId") => (ctx: { orgId?: string }) => ({ [field]: ctx.orgId })
buyerRouter.use("/invoices", crud({ model: Invoice, toDTOMany: enrichFinance, entity: "Invoice", read: "finance:read", scope: finScope(), list: { search: ["number", "orderNumber"], filters: { status: { path: "status" }, supplierId: { path: "sellerOrgId", type: "id" } }, sort: { issuedAt: "issuedAt", dueAt: "dueAt", total: "total" }, defaultSort: "-issuedAt", dateField: "issuedAt" } }))
buyerRouter.post("/invoices/:id/pay", requirePermission("finance:write"), idempotent(false), validateBody(z.object({ method: z.enum(["gateway", "bank_transfer", "cheque"]), provider: z.enum(["esewa", "khalti"]).optional(), amount: zMoney.optional(), reference: z.string().trim().max(80).optional(), proofFileId: zId.optional() })), async (req, res) => ok(res, await payInvoice(ctxOf(req), String(req.params.id), req.body)))
buyerRouter.get("/invoices/:id/pdf", requirePermission("finance:read"), async (req, res) => {
  const inv = await Invoice.findOne({ _id: String(req.params.id), buyerOrgId: ctxOf(req).orgId })
  if (!inv) throw notFound("Invoice")
  const { invoicePdf } = await import("../modules/documents/pdf.js")
  await invoicePdf(res, inv)
})
buyerRouter.use("/payments", crud({ model: Payment, toDTOMany: enrichFinance, entity: "Payment", read: "finance:read", scope: finScope(), list: { search: ["reference", "gatewayRef"], filters: { status: { path: "status" }, gateway: { path: "gateway" }, type: { path: "type" } }, dateField: "createdAt" } }))
buyerRouter.use("/credit-notes", crud({ model: CreditNote, toDTOMany: enrichFinance, entity: "Credit note", read: "finance:read", scope: finScope(), list: { search: ["number"], filters: { status: { path: "status" } }, dateField: "issuedAt" } }))
buyerRouter.use("/refunds", crud({ model: Refund, toDTOMany: enrichFinance, entity: "Refund", read: "finance:read", scope: finScope(), list: { search: ["reference"], filters: { status: { path: "status" }, source: { path: "source" } }, dateField: "createdAt" } }))
buyerRouter.use("/credit-accounts", crud({
  model: CreditAccount, entity: "Credit account", read: "finance:read", write: "finance:write", scope: finScope(), list: { filters: { status: { path: "status" }, supplierId: { path: "sellerOrgId", type: "id" } } },
  create: z.object({ supplierId: zId, requestedLimit: zMoney, requestedDays: z.number().int().min(7).max(180), notes: zText(1000).optional() }),
  beforeCreate: async (ctx, d) => {
    const seller = await Organization.findOne({ _id: d.supplierId, kind: "seller", status: "verified" })
    if (!seller) throw notFound("Supplier")
    const existing = await CreditAccount.findOne({ sellerOrgId: d.supplierId, buyerOrgId: ctx.orgId })
    if (existing && existing.status !== "rejected") throw new AppError("CONFLICT", "A credit account already exists with this supplier")
    if (existing) await existing.deleteOne()
    await notifyOrg(d.supplierId, { event: "order.updated", title: "Trade credit requested", body: `Limit NPR ${d.requestedLimit / 100}, ${d.requestedDays} days`, link: "/customers" }, "customers:write").catch(() => undefined)
    // Limit is granted by the seller; buyer can only request.
    return { sellerOrgId: d.supplierId, buyerOrgId: ctx.orgId, requestedLimit: d.requestedLimit, requestedDays: d.requestedDays, notes: d.notes, status: "requested", limit: 0, used: 0 }
  },
}))
buyerRouter.get("/finance/summary", requirePermission("finance:read"), async (req, res) => {
  const orgId = oid(orgOf(req))
  const now = new Date()
  const [inv] = await Invoice.aggregate([{ $match: { buyerOrgId: orgId, status: { $nin: ["void", "paid"] } } }, { $group: { _id: null, outstanding: { $sum: { $subtract: ["$total", { $add: ["$paid", "$credited"] }] } }, overdue: { $sum: { $cond: [{ $lt: ["$dueAt", now] }, { $subtract: ["$total", { $add: ["$paid", "$credited"] }] }, 0] } }, count: { $sum: 1 } } }])
  const since = new Date(now.getFullYear(), now.getMonth(), 1)
  const [spend] = await SellerOrder.aggregate([{ $match: { buyerOrgId: orgId, placedAt: { $gte: since }, status: { $nin: ["cancelled", "rejected", "pending_approval"] } } }, { $group: { _id: null, t: { $sum: "$total" } } }])
  const credit = await CreditAccount.find({ buyerOrgId: orgId, status: "approved" }).lean()
  ok(res, { outstanding: toMajor(inv?.outstanding ?? 0), overdue: toMajor(inv?.overdue ?? 0), openInvoices: inv?.count ?? 0, spendThisMonth: toMajor(spend?.t ?? 0), creditLimit: toMajor(credit.reduce((a, c) => a + c.limit, 0)), creditUsed: toMajor(credit.reduce((a, c) => a + c.used, 0)) })
})

/* ------------------------------- After-sales ------------------------------- */
buyerRouter.get("/returns", requirePermission("orders:read"), async (req, res) => { const { items, meta } = await paginate(ReturnRequest, req.query as Record<string, unknown>, { search: ["number", "order.number"], filters: { status: { path: "status" }, type: { path: "type" } }, dateField: "createdAt" }, { buyerOrgId: ctxOf(req).orgId }); ok(res, await Promise.all(items.map(returnDTO)), meta) })
buyerRouter.get("/returns/:id", requirePermission("orders:read"), async (req, res) => { const r = await ReturnRequest.findOne({ _id: String(req.params.id), buyerOrgId: ctxOf(req).orgId }); if (!r) throw notFound("Return"); ok(res, await returnDTO(r)) })
buyerRouter.post("/returns", requirePermission("orders:manage"), validateBody(z.object({ orderId: zId, type: z.enum(["return", "replacement"]), items: z.array(z.object({ orderItemId: zId, quantity: qty, reason: z.string().trim().min(3).max(500), batchNumber: z.string().max(60).optional() })).min(1).max(100), attachmentIds: z.array(zId).max(10).default([]), notes: zText(2000).optional() })), async (req, res) => created(res, await createReturn(ctxOf(req), req.body)))
buyerRouter.get("/disputes", requirePermission("orders:read"), async (req, res) => { const { items, meta } = await paginate(Dispute, req.query as Record<string, unknown>, { search: ["number", "subject", "order.number"], filters: { status: { path: "status" } }, dateField: "createdAt" }, { buyerOrgId: ctxOf(req).orgId }); ok(res, await Promise.all(items.map((d) => disputeDTO(d, "buyer"))), meta) })
const ownDispute = async (req: Parameters<typeof ctxOf>[0]) => { const d = await Dispute.findOne({ _id: String(req.params.id), buyerOrgId: ctxOf(req).orgId }); if (!d) throw notFound("Dispute"); return d }
buyerRouter.get("/disputes/:id", requirePermission("orders:read"), async (req, res) => ok(res, await disputeDTO(await ownDispute(req), "buyer")))
buyerRouter.post("/disputes", requirePermission("orders:manage"), validateBody(z.object({ orderId: zId, subject: z.string().trim().min(3).max(200), description: z.string().trim().min(10).max(5000), attachmentIds: z.array(zId).max(10).default([]) })), async (req, res) => created(res, await createDispute(ctxOf(req), req.body)))
buyerRouter.post("/disputes/:id/messages", requirePermission("orders:manage"), validateBody(z.object({ message: z.string().trim().min(1).max(5000) })), async (req, res) => ok(res, await disputeMessage(ctxOf(req), await ownDispute(req), "buyer", req.body.message)))
buyerRouter.post("/disputes/:id/escalate", requirePermission("orders:manage"), async (req, res) => ok(res, await escalateDispute(ctxOf(req), await ownDispute(req), "buyer")))

buyerRouter.get("/reviews", requirePermission("orders:read"), async (req, res) => { const { items, meta } = await paginate(Review, req.query as Record<string, unknown>, { filters: { supplierId: { path: "sellerOrgId", type: "id" } } }, { buyerOrgId: ctxOf(req).orgId }); ok(res, items, meta) })
buyerRouter.post("/reviews", requirePermission("reviews:write"), validateBody(z.object({ orderId: zId, rating: z.number().int().min(1).max(5), ratings: z.object({ quality: z.number().int().min(1).max(5), delivery: z.number().int().min(1).max(5), communication: z.number().int().min(1).max(5), packaging: z.number().int().min(1).max(5) }).partial().optional(), comment: zText(2000).optional() })), async (req, res) => {
  const ctx = ctxOf(req)
  const so = await SellerOrder.findOne({ _id: req.body.orderId, buyerOrgId: ctx.orgId, status: { $in: ["delivered", "completed"] } })
  if (!so) throw invalidState("Only delivered orders can be reviewed")
  if (await Review.exists({ sellerOrderId: so._id })) throw new AppError("CONFLICT", "You already reviewed this order")
  created(res, await Review.create({ sellerOrderId: so._id, buyerOrgId: ctx.orgId, sellerOrgId: so.sellerOrgId, buyerName: so.buyer?.name, rating: req.body.rating, ratings: req.body.ratings, comment: req.body.comment }))
})

/* ------------------------------- Suppliers & favourites ------------------------------- */
buyerRouter.get("/suppliers", requirePermission("orders:read"), async (req, res) => {
  const ctx = ctxOf(req)
  const rows = await SellerOrder.aggregate([{ $match: { buyerOrgId: oid(ctx.orgId!), status: { $nin: ["cancelled", "rejected", "pending_approval"] } } }, { $group: { _id: "$sellerOrgId", orders: { $sum: 1 }, spend: { $sum: "$total" }, last: { $max: "$placedAt" } } }, { $sort: { spend: -1 } }, { $limit: 200 }])
  const favs = await Favourite.find({ orgId: ctx.orgId, kind: "suppliers" }).lean()
  const ids = [...new Set([...rows.map((r) => String(r._id)), ...favs.map((f) => String(f.refId))])]
  const orgs = await Organization.find({ _id: { $in: ids } })
  const logo = await logoMap(orgs)
  const statsBy = new Map(rows.map((r) => [String(r._id), r]))
  const favBy = new Map(favs.map((f) => [String(f.refId), f]))
  const data = orgs.map((o) => { const st = statsBy.get(String(o._id)); return { ...supplierSummary(o, logo), id: String(o._id), preferred: !!favBy.get(String(o._id))?.preferred, favourite: favBy.has(String(o._id)), orderCount: st?.orders ?? 0, totalSpend: toMajor(st?.spend ?? 0), lastOrderAt: st?.last } })
  ok(res, data, { page: 1, limit: data.length, total: data.length, totalPages: 1 })
})
buyerRouter.get("/suppliers/:id/history", requirePermission("orders:read"), async (req, res) => {
  const sos = await SellerOrder.find({ buyerOrgId: ctxOf(req).orgId, sellerOrgId: String(req.params.id) }).sort({ placedAt: -1 }).limit(50)
  ok(res, sos.map((s) => ({ id: String(s._id), number: s.number, status: s.status, total: toMajor(s.total), placedAt: s.placedAt })))
})
buyerRouter.post("/suppliers/:id/preferred", requirePermission("suppliers:manage"), async (req, res) => {
  if (!(await Organization.exists({ _id: String(req.params.id), kind: "seller" }))) throw notFound("Supplier")
  await Favourite.updateOne({ orgId: ctxOf(req).orgId, kind: "suppliers", refId: String(req.params.id) }, { $set: { preferred: true } }, { upsert: true })
  ok(res, { preferred: true })
})
buyerRouter.delete("/suppliers/:id/preferred", requirePermission("suppliers:manage"), async (req, res) => { await Favourite.updateOne({ orgId: ctxOf(req).orgId, kind: "suppliers", refId: String(req.params.id) }, { $set: { preferred: false } }); ok(res, { preferred: false }) })
buyerRouter.get("/favourites/:kind", async (req, res) => {
  const kind = parse(z.enum(["products", "suppliers"]), String(req.params.kind))
  const favs = await Favourite.find({ orgId: ctxOf(req).orgId, kind }).sort({ createdAt: -1 }).limit(500).lean()
  ok(res, favs.map((f) => ({ id: String(f.refId), kind, createdAt: f.createdAt })))
})
buyerRouter.post("/favourites/:kind", validateBody(z.object({ id: zId })), async (req, res) => {
  const kind = parse(z.enum(["products", "suppliers"]), String(req.params.kind))
  const exists = kind === "products" ? await Product.exists({ _id: req.body.id, status: "active" }) : await Organization.exists({ _id: req.body.id, kind: "seller" })
  if (!exists) throw notFound(kind === "products" ? "Product" : "Supplier")
  await Favourite.updateOne({ orgId: ctxOf(req).orgId, kind, refId: req.body.id }, { $setOnInsert: { preferred: false } }, { upsert: true })
  ok(res, { id: req.body.id, favourite: true })
})
buyerRouter.delete("/favourites/:kind/:id", async (req, res) => { await Favourite.deleteOne({ orgId: ctxOf(req).orgId, kind: String(req.params.kind), refId: String(req.params.id) }); ok(res, { id: String(req.params.id), favourite: false }) })

/* ------------------------------- Collaboration, reports ------------------------------- */
buyerRouter.use("/rfqs", requireVerifiedOrg, buyerRfqRouter)
buyerRouter.use("/conversations", conversationsRouter("buyer"))
buyerRouter.use("/support/tickets", ticketsRouter("buyer"))
buyerRouter.use("/", reportsRouter("buyer"))
