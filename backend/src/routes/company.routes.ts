import { assertPublicUrl, zHttpUrl, zPublicHttpsUrl } from "../lib/ssrf.js"
import { Router } from "express"
import mongoose, { Schema } from "mongoose"
import { z } from "zod"
import { byOrg, crud } from "../lib/crud.js"
import { encrypt, randomToken, sha256 } from "../lib/crypto.js"
import { AppError, invalidState, notFound } from "../lib/errors.js"
import { created, ok } from "../lib/http.js"
import { toMajor } from "../lib/money.js"
import { escapeRegex, paginate } from "../lib/query.js"
import { oid, withTransaction } from "../lib/mongo.js"
import { zAddress, zDate, zId, zMoney, zPhone, zText } from "../lib/validators.js"
import { authenticate, invalidateOrgPrincipals, requirePermission, requireStepUp } from "../middleware/auth.js"
import { actorOf, ctxOf, orgOf, type Ctx } from "../middleware/context.js"
import { idempotent } from "../middleware/idempotency.js"
import { bumpOnWrite } from "../middleware/response-cache.js"
import { parse, validateBody } from "../middleware/validate.js"
import { appendAudit } from "../modules/audit/audit.model.js"
import { organizationDTO } from "../modules/auth/auth.service.js"
import { Product } from "../modules/catalog/catalog.models.js"
import { productRouter } from "../modules/catalog/product.routes.js"
import { decideReturn, disputeDTO, disputeMessage, escalateDispute, markReplaced, receiveReturn, resolveDispute, returnDTO } from "../modules/commerce/aftersales.service.js"
import { Contract, Dispute, ReturnRequest, Review } from "../modules/commerce/models.js"
import { nextNumber } from "../modules/common/counter.model.js"
import { creditNotePdf, invoicePdf, settlementPdf } from "../modules/documents/pdf.js"
import { sellerBalance } from "../modules/finance/commission.service.js"
import { CreditAccount, CreditNote, Invoice, Payment, Refund, Settlement } from "../modules/finance/finance.models.js"
import { completeRefund, verifyOfflinePayment } from "../modules/finance/payments.service.js"
import { enrichFinance } from "../modules/finance/finance.dto.js"
import { assertOwnFiles, fileRefs, shareFiles } from "../modules/files/files.service.js"
import { Branch, Organization } from "../modules/identity/models.js"
import { licensesRouter, rolesRouter, teamRouter } from "../modules/identity/team.service.js"
import { inventoryRouter, warehousesRouter } from "../modules/inventory/inventory.routes.js"
import { notifyAdmins, notifyOrg } from "../modules/notifications/notify.js"
import { SellerOrder } from "../modules/orders/order.models.js"
import * as orders from "../modules/orders/order.service.js"
import { DeliveryPartner } from "../modules/orders/shipment.model.js"
import * as ship from "../modules/orders/shipment.service.js"
import { pricingRouter, promotionsRouter } from "../modules/pricing/pricing.routes.js"
import { PriceRule } from "../modules/pricing/pricing.models.js"
import { reportsRouter } from "../modules/reports/reports.routes.js"
import { sellerRfqRouter } from "../modules/rfq/rfq.routes.js"
import { Quotation, RFQ } from "../modules/commerce/models.js"
import { PurchaseOrder } from "../modules/orders/order.models.js"
import { conversationsRouter, ticketsRouter } from "../modules/support/support.routes.js"

export const companyRouter = Router()
companyRouter.use(authenticate("seller"))

/* ------------------------------- Catalog, pricing, inventory ------------------------------- */
// Writes here change what the public catalogue shows: invalidate the cached public pages.
companyRouter.use("/products", bumpOnWrite, productRouter)
companyRouter.use("/pricing", bumpOnWrite, pricingRouter)
companyRouter.use("/promotions", bumpOnWrite, promotionsRouter)
companyRouter.use("/inventory", inventoryRouter)
companyRouter.use("/warehouses", warehousesRouter)

/* ------------------------------- Orders ------------------------------- */
companyRouter.get("/orders", requirePermission("orders:read"), async (req, res) => { const r = await orders.listSellerOrders(ctxOf(req), req.query as Record<string, unknown>); ok(res, r.items, r.meta) })
companyRouter.get("/orders/:id", requirePermission("orders:read"), async (req, res) => ok(res, await orders.sellerOrderDTO(await orders.sellerOrder(ctxOf(req), String(req.params.id)))))
companyRouter.post("/orders/:id/confirm", requirePermission("orders:write"), validateBody(z.object({ note: zText(1000).optional() })), async (req, res) => ok(res, await orders.confirm(ctxOf(req), String(req.params.id), req.body.note)))
companyRouter.post("/orders/:id/reject", requirePermission("orders:write"), validateBody(z.object({ reason: z.string().trim().min(3).max(1000) })), async (req, res) => ok(res, await orders.reject(ctxOf(req), String(req.params.id), req.body.reason)))
companyRouter.post("/orders/:id/allocate", requirePermission("orders:write"), async (req, res) => ok(res, await orders.allocate(ctxOf(req), String(req.params.id))))
companyRouter.put("/orders/:id/allocations", requirePermission("orders:write"), validateBody(z.object({ items: z.array(z.object({ orderItemId: zId, allocations: z.array(z.object({ batchId: zId, quantity: z.number().int().min(1) })).min(1).max(20) })).min(1).max(200) })), async (req, res) => ok(res, await orders.saveAllocations(ctxOf(req), String(req.params.id), req.body)))
companyRouter.post("/orders/:id/status", requirePermission("orders:write"), validateBody(z.object({ status: z.enum(["processing", "packed"]), note: zText(1000).optional() })), async (req, res) => ok(res, await orders.setStatus(ctxOf(req), String(req.params.id), req.body.status, req.body.note)))
companyRouter.post("/orders/:id/cancellation", requirePermission("orders:write"), validateBody(z.object({ decision: z.enum(["approve", "decline"]), reason: zText(1000).optional() })), async (req, res) => ok(res, await orders.handleCancellation(ctxOf(req), String(req.params.id), req.body.decision, req.body.reason)))
companyRouter.post("/orders/:id/invoice", requirePermission("finance:write"), async (req, res) => ok(res, await orders.generateInvoice(ctxOf(req), String(req.params.id))))

/* ------------------------------- Logistics ------------------------------- */
companyRouter.get("/shipments", requirePermission("logistics:read"), async (req, res) => { const r = await ship.listShipments({ sellerOrgId: ctxOf(req).orgId }, req.query as Record<string, unknown>); ok(res, r.items, r.meta) })
companyRouter.get("/shipments/:id", requirePermission("logistics:read"), async (req, res) => ok(res, await ship.shipmentDTO(await ship.getShipment(ctxOf(req), String(req.params.id)))))
companyRouter.post("/shipments", requirePermission("logistics:write"), validateBody(z.object({ orderId: zId, warehouseId: zId, items: z.array(z.object({ orderItemId: zId, quantity: z.number().int().min(1) })).min(1).max(200), deliveryPartnerId: zId.optional(), trackingNumber: z.string().trim().max(80).optional(), coldChain: z.boolean().default(false), documentIds: z.array(zId).max(10).default([]), notes: zText(1000).optional() })), async (req, res) => created(res, await ship.createShipment(ctxOf(req), req.body)))
companyRouter.post("/shipments/:id/status", requirePermission("logistics:write"), validateBody(z.object({ status: z.enum(["picked", "in_transit", "out_for_delivery", "delivered", "failed", "returned"]), location: z.string().max(200).optional(), note: zText(1000).optional(), proofOfDelivery: z.object({ receivedBy: z.string().trim().min(2).max(120), fileIds: z.array(zId).max(5).default([]) }).optional() })), async (req, res) => ok(res, await ship.updateShipmentStatus(ctxOf(req), String(req.params.id), req.body)))
companyRouter.post("/shipments/:id/location", requirePermission("logistics:write"), validateBody(z.object({ lat: z.number().min(-90).max(90).optional(), lng: z.number().min(-180).max(180).optional(), label: z.string().trim().min(2).max(200).optional(), eta: z.string().datetime().transform((s) => new Date(s)).optional() })), async (req, res) => ok(res, await ship.updateShipmentLocation(ctxOf(req), String(req.params.id), req.body)))
companyRouter.post("/shipments/:id/temperature-logs", requirePermission("logistics:write"), validateBody(z.object({ tempC: z.number().min(-80).max(80), recordedAt: z.string().datetime().transform((s) => new Date(s)) })), async (req, res) => ok(res, await ship.logTemperature(ctxOf(req), String(req.params.id), req.body)))
companyRouter.use("/delivery-partners", crud({
  model: DeliveryPartner, entity: "Delivery partner", read: "logistics:read", write: "logistics:write", stamp: byOrg(), remove: "soft",
  scope: (ctx, req) => (req.method === "GET" ? { $or: [{ orgId: ctx.orgId }, { orgId: null }] } : { orgId: ctx.orgId }),
  list: { search: ["name", "contactName", "phone"], filters: { status: { path: "status" }, coldChainCapable: { path: "coldChainCapable", type: "bool" } } },
  create: z.object({ name: z.string().trim().min(2).max(120), contactName: z.string().max(120).optional(), phone: zPhone, email: z.string().email().optional(), coldChainCapable: z.boolean().default(false), trackingUrlTemplate: zHttpUrl.refine((u) => u.includes("{tracking}"), "Must contain {tracking}").optional(), regions: z.array(z.string().max(60)).max(20).default([]) }),
  update: z.object({ name: z.string().trim().min(2).max(120).optional(), contactName: z.string().max(120).optional(), phone: zPhone.optional(), email: z.string().email().optional(), coldChainCapable: z.boolean().optional(), trackingUrlTemplate: zHttpUrl.optional(), regions: z.array(z.string().max(60)).max(20).optional(), status: z.enum(["active", "inactive"]).optional() }),
}))

/* ------------------------------- Customers & credit ------------------------------- */
companyRouter.get("/customers", requirePermission("customers:read"), async (req, res) => {
  const ctx = ctxOf(req)
  const q = req.query as Record<string, string>
  const rows = await SellerOrder.aggregate([{ $match: { sellerOrgId: oid(ctx.orgId!), status: { $nin: ["pending_approval"] } } }, { $group: { _id: "$buyerOrgId", orders: { $sum: 1 }, revenue: { $sum: { $cond: [{ $in: ["$status", ["cancelled", "rejected"]] }, 0, "$total"] } }, last: { $max: "$placedAt" } } }])
  const credits = await CreditAccount.find({ sellerOrgId: ctx.orgId }).lean()
  const ids = [...new Set([...rows.map((r) => String(r._id)), ...credits.map((c) => String(c.buyerOrgId))])]
  const filter: Record<string, unknown> = { _id: { $in: ids } }
  if (q.search) filter.legalName = new RegExp(escapeRegex(q.search.slice(0, 100)), "i")
  if (q.type && q.type !== "all") filter.type = q.type
  const page = Math.max(1, Number(q.page) || 1), limit = Math.min(100, Number(q.limit) || 20)
  const [orgs, total] = await Promise.all([Organization.find(filter).sort({ legalName: 1 }).skip((page - 1) * limit).limit(limit), Organization.countDocuments(filter)])
  const st = new Map(rows.map((r) => [String(r._id), r]))
  const cr = new Map(credits.map((c) => [String(c.buyerOrgId), c]))
  ok(res, orgs.map((o) => { const s = st.get(String(o._id)); const c = cr.get(String(o._id)); return { id: String(o._id), name: o.legalName, type: o.type, email: o.email, phone: o.phone, address: o.address, verified: o.status === "verified", status: o.status, orders: s?.orders ?? 0, revenue: toMajor(s?.revenue ?? 0), lastOrderAt: s?.last, credit: c ? { id: String(c._id), status: c.status, limit: toMajor(c.limit), used: toMajor(c.used), days: c.creditDays, requestedLimit: toMajor(c.requestedLimit), requestedDays: c.requestedDays } : null } }), { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) })
})
companyRouter.get("/customers/:id", requirePermission("customers:read"), async (req, res) => {
  const ctx = ctxOf(req)
  const rel = await SellerOrder.exists({ sellerOrgId: ctx.orgId, buyerOrgId: String(req.params.id) }) || await CreditAccount.exists({ sellerOrgId: ctx.orgId, buyerOrgId: String(req.params.id) })
  if (!rel) throw notFound("Customer")
  const o = await Organization.findById(String(req.params.id))
  if (!o) throw notFound("Customer")
  const recent = await SellerOrder.find({ sellerOrgId: ctx.orgId, buyerOrgId: o._id }).sort({ placedAt: -1 }).limit(10).select("number status total placedAt").lean()
  const credit = await CreditAccount.findOne({ sellerOrgId: ctx.orgId, buyerOrgId: o._id })
  const { effectiveEligibility } = await import("../modules/auth/auth.service.js")
  ok(res, { id: String(o._id), name: o.legalName, type: o.type, email: o.email, phone: o.phone, address: o.address, status: o.status, eligibility: effectiveEligibility(o), credit, recentOrders: recent.map((r) => ({ id: String(r._id), number: r.number, status: r.status, total: toMajor(r.total), placedAt: r.placedAt })) })
})
/** Seller sets trade-credit terms. This is seller-extended credit between trading parties; the platform never lends or holds funds. */
companyRouter.post("/customers/:id/credit-terms", requirePermission("customers:write"), validateBody(z.object({ decision: z.enum(["approve", "reject", "suspend", "update"]).default("approve"), limit: zMoney.optional(), creditDays: z.number().int().min(0).max(180).optional(), notes: zText(1000).optional() })), async (req, res) => {
  const ctx = ctxOf(req)
  const buyer = await Organization.findOne({ _id: String(req.params.id), kind: "buyer" })
  if (!buyer) throw notFound("Customer")
  if (req.body.decision !== "reject" && buyer.status !== "verified") throw invalidState("Credit can only be extended to verified buyers")
  const acc = (await CreditAccount.findOne({ sellerOrgId: ctx.orgId, buyerOrgId: buyer._id })) ?? new CreditAccount({ sellerOrgId: ctx.orgId, buyerOrgId: buyer._id })
  const before = { status: acc.status, limit: acc.limit }
  if (req.body.decision === "approve" || req.body.decision === "update") {
    if (req.body.limit == null) throw new AppError("VALIDATION_ERROR", "Set a credit limit", [{ field: "limit", message: "Required" }])
    if (req.body.limit < acc.used) throw new AppError("VALIDATION_ERROR", `Limit cannot be below current usage (${acc.used / 100})`)
    acc.limit = req.body.limit
    acc.creditDays = req.body.creditDays ?? acc.creditDays
    acc.status = "approved"
  } else acc.status = req.body.decision === "reject" ? "rejected" : "suspended"
  acc.notes = req.body.notes ?? acc.notes
  await acc.save()
  await appendAudit({ actor: actorOf(ctx), action: `credit.${req.body.decision}`, entity: { type: "credit_account", id: String(acc._id), label: buyer.legalName }, changes: [{ field: "status", from: before.status, to: acc.status }, { field: "limit", from: toMajor(before.limit), to: toMajor(acc.limit) }], ip: ctx.ip })
  await notifyOrg(String(buyer._id), { event: "payment.received", title: `Trade credit ${acc.status}`, body: acc.status === "approved" ? `Limit NPR ${acc.limit / 100}, ${acc.creditDays} days` : req.body.notes ?? "" }, "finance:read").catch(() => undefined)
  ok(res, acc)
})

/* ------------------------------- Contracts ------------------------------- */
const contractInput = z.object({ buyerId: zId, title: z.string().trim().min(3).max(200), startsAt: zDate, endsAt: zDate, items: z.array(z.object({ productId: zId, unitPrice: zMoney, committedQty: z.number().int().min(1) })).min(1).max(200), paymentTerms: zText(1000).optional(), deliveryTerms: zText(1000).optional(), documentIds: z.array(zId).max(10).default([]) })
const contractDTO = async (c: InstanceType<typeof Contract>) => { const f = await fileRefs(c.documentIds); return { ...(c.toJSON() as object), documents: c.documentIds.map((id) => f.get(String(id))).filter(Boolean) } }
const ownContract = async (ctx: Ctx, id: string) => { const c = await Contract.findOne({ _id: id, sellerOrgId: ctx.orgId }); if (!c) throw notFound("Contract"); return c }
companyRouter.get("/contracts", requirePermission("contracts:read"), async (req, res) => { const { items, meta } = await paginate(Contract, req.query as Record<string, unknown>, { search: ["number", "title", "buyer.name"], filters: { status: { path: "status" }, buyerId: { path: "buyerOrgId", type: "id" } }, dateField: "startsAt" }, { sellerOrgId: ctxOf(req).orgId }); ok(res, await Promise.all(items.map(contractDTO)), meta) })
companyRouter.get("/contracts/:id", requirePermission("contracts:read"), async (req, res) => ok(res, await contractDTO(await ownContract(ctxOf(req), String(req.params.id)))))
companyRouter.get("/contracts/:id/fulfilment", requirePermission("contracts:read"), async (req, res) => {
  const c = await ownContract(ctxOf(req), String(req.params.id))
  const delivered = await SellerOrder.aggregate([{ $match: { sellerOrgId: c.sellerOrgId, buyerOrgId: c.buyerOrgId, status: { $in: ["delivered", "completed"] }, deliveredAt: { $gte: c.startsAt, $lte: c.endsAt } } }, { $unwind: "$items" }, { $group: { _id: "$items.productId", qty: { $sum: "$items.quantity" } } }])
  const by = new Map(delivered.map((d) => [String(d._id), d.qty]))
  ok(res, c.items.map((i) => ({ productId: String(i.productId), productName: i.productName, committedQty: i.committedQty, deliveredQty: by.get(String(i.productId)) ?? 0, pct: i.committedQty ? Math.round(((by.get(String(i.productId)) ?? 0) / i.committedQty) * 100) : 0 })))
})
/** Contract lines may only reference the seller's own products, priced at or below MRP (they become contract price rules). */
async function contractItems(ctx: Ctx, items: z.infer<typeof contractInput>["items"]) {
  const ps = await Product.find({ _id: { $in: items.map((i) => i.productId) }, orgId: ctx.orgId }).select("name mrp").lean()
  if (ps.length !== new Set(items.map((i) => i.productId)).size) throw notFound("Product")
  for (const i of items) { const p = ps.find((x) => String(x._id) === i.productId)!; if (p.mrp != null && i.unitPrice > p.mrp) throw new AppError("VALIDATION_ERROR", `${p.name}: contract price exceeds MRP`) }
  return items.map((i) => ({ ...i, productName: ps.find((x) => String(x._id) === i.productId)!.name }))
}
const contractBuyer = async (buyerId: string) => {
  const buyer = await Organization.findOne({ _id: buyerId, kind: "buyer", status: "verified" })
  if (!buyer) throw notFound("Buyer")
  return buyer
}
companyRouter.post("/contracts", requirePermission("contracts:write"), validateBody(contractInput), async (req, res) => {
  const ctx = ctxOf(req)
  const b = req.body as z.infer<typeof contractInput>
  if (b.endsAt <= b.startsAt) throw new AppError("VALIDATION_ERROR", "End date must be after start date")
  await assertOwnFiles(ctx, b.documentIds)
  const buyer = await contractBuyer(b.buyerId)
  const items = await contractItems(ctx, b.items)
  const c = await Contract.create({ number: await nextNumber("CTR"), sellerOrgId: ctx.orgId, buyerOrgId: buyer._id, buyer: { name: buyer.legalName }, title: b.title, startsAt: b.startsAt, endsAt: b.endsAt, paymentTerms: b.paymentTerms, deliveryTerms: b.deliveryTerms, documentIds: b.documentIds, items, createdBy: { id: ctx.userId, name: ctx.name } })
  created(res, await contractDTO(c))
})
companyRouter.patch("/contracts/:id", requirePermission("contracts:write"), validateBody(contractInput.partial()), async (req, res) => {
  const ctx = ctxOf(req)
  const b = req.body as Partial<z.infer<typeof contractInput>>
  const c = await ownContract(ctx, String(req.params.id))
  if (c.status !== "draft") throw invalidState("Only draft contracts can be edited; renew to change an active contract")
  // Same validation as creation: an unchecked edit could price another seller's product or attach another org's files.
  const { buyerId, items, documentIds, ...rest } = b
  if (documentIds) { await assertOwnFiles(ctx, documentIds); c.documentIds = documentIds as never }
  if (items) c.items = (await contractItems(ctx, items)) as never
  if (buyerId) { const buyer = await contractBuyer(buyerId); c.buyerOrgId = buyer._id; c.buyer = { name: buyer.legalName } as never }
  c.set(rest)
  if (c.endsAt <= c.startsAt) throw new AppError("VALIDATION_ERROR", "End date must be after start date")
  await c.save()
  ok(res, await contractDTO(c))
})
/** Send = activate: contract prices become `contract` price rules (highest precedence in the engine). */
companyRouter.post("/contracts/:id/send", requirePermission("contracts:write"), async (req, res) => {
  const ctx = ctxOf(req)
  const out = await withTransaction(async (s) => {
    const c = await Contract.findOne({ _id: String(req.params.id), sellerOrgId: ctx.orgId, status: "draft" }).session(s)
    if (!c) throw invalidState("Only draft contracts can be sent")
    const rules = await PriceRule.create(c.items.map((i) => ({ orgId: ctx.orgId, name: `Contract ${c.number}`, type: "contract", productId: i.productId, customerId: c.buyerOrgId, contractId: c._id, tiers: [{ minQty: 1, unitPrice: i.unitPrice }], effectiveFrom: c.startsAt, effectiveTo: c.endsAt, priority: 90 })), { session: s, ordered: true })
    c.priceRuleIds = rules.map((r) => r._id)
    c.status = "active"
    await c.save({ session: s })
    await appendAudit({ actor: actorOf(ctx), action: "contract.activated", entity: { type: "contract", id: String(c._id), label: c.number }, ip: ctx.ip }, s)
    return c
  })
  await shareFiles(out.documentIds, String(out.buyerOrgId), ctx.orgId)
  await notifyOrg(String(out.buyerOrgId), { event: "order.updated", title: `Contract ${out.number} active`, body: out.title, link: "/account/suppliers" }).catch(() => undefined)
  ok(res, await contractDTO(out))
})
companyRouter.post("/contracts/:id/terminate", requirePermission("contracts:write"), validateBody(z.object({ reason: z.string().trim().min(3).max(1000) })), async (req, res) => {
  const ctx = ctxOf(req)
  const c = await ownContract(ctx, String(req.params.id))
  if (c.status !== "active") throw invalidState("Only active contracts can be terminated")
  await PriceRule.updateMany({ _id: { $in: c.priceRuleIds } }, { deactivatedAt: new Date() })
  c.status = "terminated"
  await c.save()
  await appendAudit({ actor: actorOf(ctx), action: "contract.terminated", entity: { type: "contract", id: String(c._id), label: c.number }, reason: req.body.reason, ip: ctx.ip })
  ok(res, await contractDTO(c))
})
companyRouter.post("/contracts/:id/renew", requirePermission("contracts:write"), validateBody(z.object({ endsAt: zDate })), async (req, res) => {
  const ctx = ctxOf(req)
  const c = await ownContract(ctx, String(req.params.id))
  if (!["active", "expired"].includes(c.status)) throw invalidState("Only active or expired contracts can be renewed")
  const startsAt = c.endsAt > new Date() ? new Date(+c.endsAt + 1) : new Date()
  if (req.body.endsAt <= startsAt) throw new AppError("VALIDATION_ERROR", "Renewal end must be after the current end date")
  const n = await Contract.create({ number: await nextNumber("CTR"), sellerOrgId: c.sellerOrgId, buyerOrgId: c.buyerOrgId, buyer: c.buyer, title: c.title, startsAt, endsAt: req.body.endsAt, items: c.items.map((i) => ({ productId: i.productId, productName: i.productName, unitPrice: i.unitPrice, committedQty: i.committedQty })), paymentTerms: c.paymentTerms, deliveryTerms: c.deliveryTerms, documentIds: c.documentIds, createdBy: { id: ctx.userId, name: ctx.name } })
  ok(res, await contractDTO(n))
})

/* ------------------------------- Finance ------------------------------- */
const sel = (ctx: { orgId?: string }) => ({ sellerOrgId: ctx.orgId })
companyRouter.use("/invoices", crud({ model: Invoice, toDTOMany: enrichFinance, entity: "Invoice", read: "finance:read", scope: sel, list: { search: ["number", "orderNumber"], filters: { status: { path: "status" }, buyerId: { path: "buyerOrgId", type: "id" } }, sort: { issuedAt: "issuedAt", dueAt: "dueAt", total: "total" }, defaultSort: "-issuedAt", dateField: "issuedAt" }, exportColumns: [{ header: "Invoice", value: (r) => r.number }, { header: "Order", value: (r) => r.orderNumber }, { header: "Issued", value: (r) => r.issuedAt }, { header: "Due", value: (r) => r.dueAt }, { header: "Total", value: (r) => r.total }, { header: "Paid", value: (r) => r.paid }, { header: "Status", value: (r) => r.status }] }))
companyRouter.get("/invoices/:id/pdf", requirePermission("finance:read"), async (req, res) => { const i = await Invoice.findOne({ _id: String(req.params.id), sellerOrgId: ctxOf(req).orgId }); if (!i) throw notFound("Invoice"); await invoicePdf(res, i) })
companyRouter.post("/invoices/:id/remind", requirePermission("finance:write"), async (req, res) => {
  const i = await Invoice.findOne({ _id: String(req.params.id), sellerOrgId: ctxOf(req).orgId, status: { $in: ["issued", "partially_paid", "overdue"] } })
  if (!i) throw invalidState("Invoice has no outstanding balance")
  const { redis } = await import("../lib/redis.js")
  if (!(await redis.set(`remind:${i._id}`, "1", "EX", 86400, "NX"))) throw new AppError("RATE_LIMITED", "A reminder was already sent in the last 24 hours")
  await notifyOrg(String(i.buyerOrgId), { event: "invoice.issued", title: `Payment reminder: ${i.number}`, body: `NPR ${(i.total - i.paid - i.credited) / 100} due ${i.dueAt.toISOString().slice(0, 10)}`, link: `/account/finance/invoices/${i._id}` }, "finance:read")
  ok(res, { sent: true })
})
companyRouter.use("/credit-notes", crud({
  model: CreditNote, toDTOMany: enrichFinance, entity: "Credit note", read: "finance:read", write: "finance:write", scope: sel, list: { search: ["number", "reason"], filters: { status: { path: "status" } }, dateField: "issuedAt" },
  create: z.object({ invoiceId: zId, amount: zMoney, reason: z.string().trim().min(3).max(1000) }),
  beforeCreate: async (ctx, d) => {
    const inv = await Invoice.findOne({ _id: d.invoiceId, sellerOrgId: ctx.orgId })
    if (!inv) throw notFound("Invoice")
    const credited = await CreditNote.aggregate([{ $match: { invoiceId: inv._id, status: { $ne: "void" } } }, { $group: { _id: null, t: { $sum: "$amount" } } }])
    if (d.amount <= 0 || d.amount + (credited[0]?.t ?? 0) > inv.total) throw new AppError("VALIDATION_ERROR", "Credit exceeds invoice total less prior credits")
    await Invoice.updateOne({ _id: inv._id }, { $inc: { credited: d.amount } })
    return { ...d, number: await nextNumber("CN"), buyerOrgId: inv.buyerOrgId, sellerOrgId: ctx.orgId }
  },
}))
companyRouter.get("/credit-notes/:id/pdf", requirePermission("finance:read"), async (req, res) => { const c = await CreditNote.findOne({ _id: String(req.params.id), sellerOrgId: ctxOf(req).orgId }); if (!c) throw notFound("Credit note"); await creditNotePdf(res, c) })

const paymentScope = async (ctx: Ctx) => ({ $or: [{ sellerOrgId: oid(ctx.orgId!) }, { sellerOrderIds: { $in: await SellerOrder.find({ sellerOrgId: ctx.orgId }).distinct("_id") } }] })
companyRouter.get("/payments", requirePermission("finance:read"), async (req, res) => { const { items, meta } = await paginate(Payment, req.query as Record<string, unknown>, { search: ["reference", "gatewayRef"], filters: { status: { path: "status" }, gateway: { path: "gateway" } }, dateField: "createdAt" }, await paymentScope(ctxOf(req))); ok(res, await enrichFinance(items), meta) })
/** Seller records an offline receipt against an invoice (e.g. cash/cheque/bank). Recorded as verified by the seller. */
companyRouter.post("/payments", requirePermission("finance:write"), idempotent(false), validateBody(z.object({ invoiceId: zId, amount: zMoney, method: z.enum(["bank_transfer", "cheque", "cash", "other"]), reference: z.string().trim().min(2).max(80), receivedAt: zDate })), async (req, res) => {
  const ctx = ctxOf(req)
  const inv = await Invoice.findOne({ _id: req.body.invoiceId, sellerOrgId: ctx.orgId })
  if (!inv) throw notFound("Invoice")
  const balance = inv.total - inv.paid - inv.credited
  if (req.body.amount > balance) throw new AppError("VALIDATION_ERROR", `Amount exceeds balance (${balance / 100})`)
  const p = await Payment.create({ reference: await nextNumber("PAY"), gateway: req.body.method === "other" ? "manual" : req.body.method, type: "invoice_payment", buyerOrgId: inv.buyerOrgId, sellerOrgId: ctx.orgId, invoiceId: inv._id, sellerOrderIds: [inv.sellerOrderId], amount: req.body.amount, status: "awaiting_verification", method: req.body.reference, createdBy: { id: ctx.userId, name: ctx.name } })
  await verifyOfflinePayment(ctx, String(p._id), "approve", `Recorded by seller (${req.body.reference})`)
  created(res, await Payment.findById(p._id))
})
companyRouter.post("/payments/:id/verify", requirePermission("finance:write"), validateBody(z.object({ decision: z.enum(["approve", "reject"]), note: zText(500).optional() })), async (req, res) => ok(res, await verifyOfflinePayment(ctxOf(req), String(req.params.id), req.body.decision, req.body.note)))
companyRouter.use("/refunds", crud({ model: Refund, toDTOMany: enrichFinance, entity: "Refund", read: "finance:read", scope: sel, list: { search: ["reference", "reason"], filters: { status: { path: "status" }, source: { path: "source" } }, dateField: "createdAt" } }))
companyRouter.post("/refunds/:id/approve", requirePermission("finance:write"), validateBody(z.object({ gatewayRef: z.string().trim().min(2).max(120).optional() })), async (req, res) => {
  const ctx = ctxOf(req)
  const r = await Refund.findOne({ _id: String(req.params.id), sellerOrgId: ctx.orgId })
  if (!r) throw notFound("Refund")
  if (r.status === "requested") { r.status = "approved"; r.approvedBy = { id: ctx.userId, name: ctx.name }; await r.save() }
  // Completion requires proof that money was returned (gateway refund id or bank reference).
  if (req.body.gatewayRef) return ok(res, await completeRefund({ ...actorOf(ctx), type: "seller" } as never, String(r._id), { gatewayRef: req.body.gatewayRef }, { sellerOrgId: ctx.orgId }))
  ok(res, r)
})
companyRouter.post("/refunds/:id/reject", requirePermission("finance:write"), validateBody(z.object({ reason: z.string().trim().min(3).max(1000) })), async (req, res) => {
  const ctx = ctxOf(req)
  const r = await Refund.findOneAndUpdate({ _id: String(req.params.id), sellerOrgId: ctx.orgId, status: "requested" }, { status: "rejected", reason: req.body.reason }, { new: true })
  if (!r) throw invalidState("Only requested refunds can be rejected")
  await notifyAdmins({ event: "order.updated", title: `Refund ${r.reference} rejected by seller`, body: req.body.reason }, "finance:manage").catch(() => undefined)
  ok(res, r)
})
companyRouter.get("/settlements", requirePermission("finance:read"), async (req, res) => { const { items, meta } = await paginate(Settlement, req.query as Record<string, unknown>, { search: ["number"], filters: { status: { path: "status" } }, dateField: "createdAt" }, { sellerOrgId: ctxOf(req).orgId }); ok(res, items, meta) })
companyRouter.get("/settlements/:id", requirePermission("finance:read"), async (req, res) => {
  const st = await Settlement.findOne({ _id: String(req.params.id), sellerOrgId: ctxOf(req).orgId })
  if (!st) throw notFound("Settlement")
  const { LedgerEntry } = await import("../modules/finance/finance.models.js")
  ok(res, { ...(st.toJSON() as object), entries: await LedgerEntry.find({ settlementId: st._id }).sort({ createdAt: 1 }).limit(2000) })
})
companyRouter.get("/settlements/:id/statement", requirePermission("finance:read"), async (req, res) => { const st = await Settlement.findOne({ _id: String(req.params.id), sellerOrgId: ctxOf(req).orgId }); if (!st) throw notFound("Settlement"); await settlementPdf(res, st) })
companyRouter.get("/finance/summary", requirePermission("finance:read"), async (req, res) => {
  const orgId = oid(orgOf(req))
  const bal = await sellerBalance(orgId)
  const [inv] = await Invoice.aggregate([{ $match: { sellerOrgId: orgId, status: { $in: ["issued", "partially_paid", "overdue"] } } }, { $group: { _id: null, out: { $sum: { $subtract: ["$total", { $add: ["$paid", "$credited"] }] } }, overdue: { $sum: { $cond: [{ $lt: ["$dueAt", new Date()] }, { $subtract: ["$total", { $add: ["$paid", "$credited"] }] }, 0] } } } }])
  const lastPaid = await Settlement.findOne({ sellerOrgId: orgId, status: "paid" }).sort({ updatedAt: -1 }).lean()
  ok(res, { availableBalance: toMajor(bal.available), pendingBalance: toMajor(bal.pending), lifetimeGross: toMajor(bal.lifetimeGross), lifetimeCommission: toMajor(bal.lifetimeCommission), receivables: toMajor(inv?.out ?? 0), overdueReceivables: toMajor(inv?.overdue ?? 0), lastPayout: lastPaid ? { number: lastPaid.number, amount: toMajor(lastPaid.netPayout), paidAt: lastPaid.bankTransfer?.transferredAt } : null })
})
companyRouter.get("/finance/tax-summary", requirePermission("finance:read"), async (req, res) => {
  const orgId = oid(orgOf(req))
  const from = typeof req.query.from === "string" ? new Date(req.query.from) : new Date(new Date().getFullYear(), 0, 1)
  const to = typeof req.query.to === "string" ? new Date(`${req.query.to}T23:59:59Z`) : new Date()
  const rows = await Invoice.aggregate([{ $match: { sellerOrgId: orgId, status: { $ne: "void" }, issuedAt: { $gte: from, $lte: to } } }, { $unwind: "$lines" }, { $group: { _id: "$lines.taxRate", taxable: { $sum: { $subtract: ["$lines.total", "$lines.tax"] } }, tax: { $sum: "$lines.tax" } } }, { $sort: { _id: 1 } }])
  ok(res, { from, to, byRate: rows.map((r) => ({ rate: r._id ?? 0, taxableValue: toMajor(r.taxable), vat: toMajor(r.tax) })), totalTaxable: toMajor(rows.reduce((a, r) => a + r.taxable, 0)), totalVat: toMajor(rows.reduce((a, r) => a + r.tax, 0)) })
})

/* ------------------------------- After-sales ------------------------------- */
const ownReturn = async (ctx: Ctx, id: string) => { const r = await ReturnRequest.findOne({ _id: id, sellerOrgId: ctx.orgId }); if (!r) throw notFound("Return"); return r }
companyRouter.get("/returns", requirePermission("orders:read"), async (req, res) => { const { items, meta } = await paginate(ReturnRequest, req.query as Record<string, unknown>, { search: ["number", "order.number", "buyer.name"], filters: { status: { path: "status" }, type: { path: "type" } }, dateField: "createdAt" }, { sellerOrgId: ctxOf(req).orgId }); ok(res, await Promise.all(items.map(returnDTO)), meta) })
companyRouter.get("/returns/:id", requirePermission("orders:read"), async (req, res) => ok(res, await returnDTO(await ownReturn(ctxOf(req), String(req.params.id)))))
companyRouter.post("/returns/:id/approve", requirePermission("orders:write"), async (req, res) => ok(res, await decideReturn(ctxOf(req), String(req.params.id), "approve")))
companyRouter.post("/returns/:id/reject", requirePermission("orders:write"), validateBody(z.object({ reason: z.string().trim().min(3).max(1000) })), async (req, res) => ok(res, await decideReturn(ctxOf(req), String(req.params.id), "reject", req.body.reason)))
companyRouter.post("/returns/:id/receive", requirePermission("inventory:write"), validateBody(z.object({ inspection: z.array(z.object({ orderItemId: zId, condition: z.enum(["resellable", "damaged", "expired", "recalled"]), quantity: z.number().int().min(1) })).min(1).max(200) })), async (req, res) => ok(res, await receiveReturn(ctxOf(req), String(req.params.id), req.body)))
companyRouter.post("/returns/:id/refund", requirePermission("finance:write"), validateBody(z.object({ gatewayRef: z.string().trim().min(2).max(120) })), async (req, res) => {
  const ctx = ctxOf(req)
  const r = await ownReturn(ctx, String(req.params.id))
  if (r.status !== "received" || !r.refundId) throw invalidState("Receive and inspect the goods first")
  await completeRefund({ ...actorOf(ctx), type: "seller" } as never, String(r.refundId), { gatewayRef: req.body.gatewayRef }, { sellerOrgId: ctx.orgId })
  r.status = "refunded"
  await r.save()
  ok(res, await returnDTO(r))
})
companyRouter.post("/returns/:id/replace", requirePermission("orders:write"), async (req, res) => ok(res, await markReplaced(ctxOf(req), String(req.params.id))))
const ownDispute = async (ctx: Ctx, id: string) => { const d = await Dispute.findOne({ _id: id, sellerOrgId: ctx.orgId }); if (!d) throw notFound("Dispute"); return d }
companyRouter.get("/disputes", requirePermission("orders:read"), async (req, res) => { const { items, meta } = await paginate(Dispute, req.query as Record<string, unknown>, { search: ["number", "subject", "buyer.name"], filters: { status: { path: "status" } }, dateField: "createdAt" }, { sellerOrgId: ctxOf(req).orgId }); ok(res, await Promise.all(items.map((d) => disputeDTO(d, "seller"))), meta) })
companyRouter.get("/disputes/:id", requirePermission("orders:read"), async (req, res) => ok(res, await disputeDTO(await ownDispute(ctxOf(req), String(req.params.id)), "seller")))
companyRouter.post("/disputes/:id/respond", requirePermission("orders:write"), validateBody(z.object({ message: z.string().trim().min(1).max(5000), resolution: z.object({ resolutionType: z.enum(["refund", "replacement", "no_action", "partial_refund"]), resolution: z.string().trim().min(3).max(2000), refundAmount: zMoney.optional() }).optional(), escalate: z.boolean().optional() })), async (req, res) => {
  const ctx = ctxOf(req)
  let d = await ownDispute(ctx, String(req.params.id))
  await disputeMessage(ctx, d, "seller", req.body.message)
  d = await ownDispute(ctx, String(req.params.id))
  if (req.body.resolution) return ok(res, await resolveDispute(ctx, d, "seller", req.body.resolution))
  if (req.body.escalate) return ok(res, await escalateDispute(ctx, d, "seller"))
  ok(res, await disputeDTO(d, "seller"))
})
companyRouter.get("/reviews", requirePermission("customers:read"), async (req, res) => { const { items, meta } = await paginate(Review, req.query as Record<string, unknown>, { filters: { rating: { path: "rating", type: "number" } } }, { sellerOrgId: ctxOf(req).orgId, status: "published" }); ok(res, items, meta) })
companyRouter.post("/reviews/:id/reply", requirePermission("customers:write"), validateBody(z.object({ text: z.string().trim().min(2).max(1000) })), async (req, res) => { const r = await Review.findOneAndUpdate({ _id: String(req.params.id), sellerOrgId: ctxOf(req).orgId }, { reply: { text: req.body.text, at: new Date() } }, { new: true }); if (!r) throw notFound("Review"); ok(res, r) })

/* ------------------------------- RFQs (seller) ------------------------------- */
companyRouter.post("/rfqs/:id/decline", requirePermission("rfq:write"), validateBody(z.object({ reason: zText(500).optional() })), async (req, res) => {
  const ctx = ctxOf(req)
  const r = await RFQ.findOne({ _id: String(req.params.id), supplierIds: ctx.orgId })
  if (!r) throw notFound("RFQ")
  await RFQ.updateOne({ _id: r._id }, { $pull: { supplierIds: oid(ctx.orgId!) } })
  await notifyOrg(String(r.buyerOrgId), { event: "rfq.new", title: `Supplier declined ${r.number}`, body: req.body.reason ?? "" }, "rfq:read").catch(() => undefined)
  ok(res, { declined: true })
})
companyRouter.post("/rfqs/:id/withdraw-quotation", requirePermission("rfq:write"), async (req, res) => {
  const q = await Quotation.findOneAndUpdate({ rfqId: String(req.params.id), sellerOrgId: ctxOf(req).orgId, status: { $in: ["submitted", "countered", "revised"] } }, { status: "withdrawn" }, { new: true })
  if (!q) throw invalidState("Nothing to withdraw")
  ok(res, q)
})
/** Seller acknowledges the PO created from its awarded quotation. Orders are still placed by the buyer through checkout. */
companyRouter.post("/rfqs/:id/accept-po", requirePermission("rfq:write"), async (req, res) => {
  const ctx = ctxOf(req)
  const q = await Quotation.findOne({ rfqId: String(req.params.id), sellerOrgId: ctx.orgId, status: "accepted" })
  if (!q) throw invalidState("Your quotation has not been accepted")
  const po = await PurchaseOrder.findOne({ rfqId: String(req.params.id), buyerOrgId: q.buyerOrgId })
  if (!po) throw notFound("Purchase order")
  if (po.status === "sent") { po.status = "accepted"; await po.save() }
  ok(res, { purchaseOrder: { id: String(po._id), number: po.number, status: po.status } })
})
companyRouter.use("/rfqs", requireVerified(), sellerRfqRouter)
function requireVerified() { return (req: Parameters<typeof ctxOf>[0], _res: unknown, next: () => void) => { const s = req.ctx?.orgStatus; if (s !== "verified") throw new AppError("ORG_PENDING_APPROVAL", "Your organization must be verified to quote"); next() } }

/* ------------------------------- Team, messaging, search, reports ------------------------------- */
const team = teamRouter("seller", "employees:manage")
for (const [action, status] of [["disable", "suspended"], ["enable", "active"]] as const) {
  companyRouter.post(`/employees/:id/${action}`, requirePermission("employees:manage"), async (req, res) => {
    const ctx = ctxOf(req)
    const { Member, User } = await import("../modules/identity/models.js")
    const m = await Member.findOne({ userId: String(req.params.id), orgId: ctx.orgId })
    if (!m) throw notFound("Employee")
    if (String(m.userId) === ctx.userId || m.role === "owner") throw new AppError("FORBIDDEN", "This account cannot be changed here")
    await User.updateOne({ _id: m.userId, status: { $ne: "invited" } }, { status })
    if (status === "suspended") { const { revokeSessions } = await import("../modules/auth/tokens.js"); await revokeSessions(String(m.userId), { reason: "suspended" }) }
    const { invalidatePrincipal } = await import("../middleware/auth.js")
    await invalidatePrincipal(String(m.userId))
    await appendAudit({ actor: actorOf(ctx), action: `employee.${action}d`, entity: { type: "user", id: String(m.userId) }, ip: ctx.ip })
    ok(res, { id: String(m.userId), status })
  })
}
companyRouter.use("/employees", team)
companyRouter.use("/roles", rolesRouter("seller", "employees:manage"))
companyRouter.use("/conversations", conversationsRouter("seller"))
companyRouter.use("/support/tickets", ticketsRouter("seller"))
companyRouter.get("/search", async (req, res) => {
  const ctx = ctxOf(req)
  const q = String(req.query.q ?? "").trim().slice(0, 100)
  if (q.length < 1) return ok(res, { products: [], orders: [], customers: [] })
  const rx = new RegExp(q.length === 1 ? `^${escapeRegex(q)}` : escapeRegex(q), "i") // 1 char: prefix only
  const [ps, os] = await Promise.all([
    ctx.permissions.has("products:read") ? Product.find({ orgId: ctx.orgId, $or: [{ name: rx }, { sku: rx }, { genericName: rx }] }).select("name sku status").limit(6).lean() : [],
    ctx.permissions.has("orders:read") ? SellerOrder.find({ sellerOrgId: ctx.orgId, $or: [{ number: rx }, { "buyer.name": rx }] }).select("number status buyer total").limit(6).lean() : [],
  ])
  ok(res, { products: ps.map((p) => ({ id: String(p._id), name: p.name, sku: p.sku, status: p.status })), orders: os.map((o) => ({ id: String(o._id), number: o.number, status: o.status, buyer: o.buyer?.name, total: toMajor(o.total) })), customers: [...new Map(os.map((o) => [String(o.buyerOrgId), { id: String(o.buyerOrgId), name: o.buyer?.name }])).values()] })
})
companyRouter.use("/", reportsRouter("seller"))

/* ======================================================================
 * Seller organization (/organization): profile, licenses, branches, API keys, webhooks, payout account
 * ==================================================================== */
const ApiKey = mongoose.models.ApiKey ?? mongoose.model("ApiKey", new Schema({ orgId: { type: Schema.Types.ObjectId, required: true, index: true }, name: { type: String, required: true }, prefix: String, keyHash: { type: String, required: true, private: true, unique: true }, scopes: [String], expiresAt: Date, lastUsedAt: Date, revokedAt: Date, createdBy: { id: String, name: String } }, { timestamps: true }))
const Webhook = mongoose.models.Webhook ?? mongoose.model("Webhook", new Schema({ orgId: { type: Schema.Types.ObjectId, required: true, index: true }, url: { type: String, required: true }, events: [String], active: { type: Boolean, default: true }, secretEnc: { type: String, private: true }, lastDeliveryAt: Date, failures: { type: Number, default: 0 } }, { timestamps: true }))
const API_SCOPES = ["products:read", "inventory:read", "inventory:write", "orders:read", "orders:write"]
const WEBHOOK_EVENTS = ["order.created", "order.updated", "payment.verified", "shipment.updated", "inventory.low_stock", "product.reviewed"]

export const sellerOrgRouter = Router()
sellerOrgRouter.use(authenticate("seller"), bumpOnWrite)
sellerOrgRouter.get("/", async (req, res) => ok(res, await organizationDTO(orgOf(req))))
sellerOrgRouter.patch("/", requirePermission("settings:manage"), async (req, res) => {
  const ctx = ctxOf(req)
  const b = parse(z.object({ about: zText(3000).optional(), website: zHttpUrl.optional(), phone: zPhone.optional(), contactPerson: z.object({ name: z.string().max(120), designation: z.string().max(80).optional(), email: z.string().email().optional(), phone: zPhone.optional() }).optional(), minOrderValue: zMoney.optional(), deliveryRegions: z.array(z.string().max(60)).max(20).optional(), address: zAddress.optional() }), req.body)
  const org = await Organization.findById(ctx.orgId)
  if (!org) throw notFound("Organization")
  if (b.address && org.status === "verified") throw new AppError("FORBIDDEN", "Changing the registered address requires re-verification. Contact support.")
  org.set(b)
  await org.save()
  await appendAudit({ actor: actorOf(ctx), action: "organization.updated", entity: { type: "organization", id: String(org._id), label: org.legalName }, changes: Object.keys(b).map((k) => ({ field: k, from: null, to: "updated" })), ip: ctx.ip })
  ok(res, await organizationDTO(String(org._id)))
})
sellerOrgRouter.post("/logo", requirePermission("settings:manage"), validateBody(z.object({ fileId: zId })), async (req, res) => {
  const ctx = ctxOf(req)
  await assertOwnFiles(ctx, [req.body.fileId], ["logo"])
  await Organization.updateOne({ _id: ctx.orgId }, { logoFileId: req.body.fileId })
  ok(res, await organizationDTO(ctx.orgId!))
})
sellerOrgRouter.post("/submit-verification", requirePermission("settings:manage"), async (req, res) => {
  const ctx = ctxOf(req)
  const org = await Organization.findById(ctx.orgId)
  if (!org) throw notFound("Organization")
  if (!["draft", "documents_requested", "rejected", "expired", "pending"].includes(org.status)) throw invalidState(`Organization is ${org.status}`)
  const { License } = await import("../modules/identity/models.js")
  if (!(await License.exists({ orgId: org._id, status: { $in: ["pending", "verified"] } }))) throw new AppError("VALIDATION_ERROR", "Upload your licenses before submitting")
  org.status = "pending"
  await org.save()
  await invalidateOrgPrincipals(String(org._id))
  await notifyAdmins({ event: "org.status", title: `Company verification requested: ${org.legalName}`, body: org.type, link: `/companies/${org._id}` }, "companies:verify").catch(() => undefined)
  ok(res, await organizationDTO(String(org._id)))
})
sellerOrgRouter.use("/licenses", licensesRouter("seller", "settings:manage"))
sellerOrgRouter.use("/branches", crud({ model: Branch, entity: "Branch", read: "dashboard:read", write: "settings:manage", scope: byOrg(), stamp: byOrg(), remove: "soft", list: { search: ["name", "code"], filters: { status: { path: "status" } } }, create: z.object({ name: z.string().trim().min(2).max(120), code: z.string().trim().min(1).max(20), address: zAddress, phone: zPhone.optional(), email: z.string().email().optional(), licenseNumber: z.string().max(60).optional(), isHeadOffice: z.boolean().optional() }), update: z.object({ name: z.string().trim().min(2).max(120).optional(), address: zAddress.optional(), phone: zPhone.optional(), email: z.string().email().optional(), licenseNumber: z.string().max(60).optional(), status: z.enum(["active", "inactive"]).optional() }) }))
sellerOrgRouter.get("/api-keys", requirePermission("settings:manage"), async (req, res) => ok(res, await ApiKey.find({ orgId: ctxOf(req).orgId, revokedAt: null }).sort({ createdAt: -1 })))
/** The secret is shown exactly once; only its hash is stored. Creating keys requires step-up. */
sellerOrgRouter.post("/api-keys", requirePermission("settings:manage"), requireStepUp, validateBody(z.object({ name: z.string().trim().min(2).max(80), scopes: z.array(z.enum(API_SCOPES as [string, ...string[]])).min(1), expiresAt: zDate.optional() })), async (req, res) => {
  const ctx = ctxOf(req)
  const secret = `kmp_${randomToken(32)}`
  const k = await ApiKey.create({ orgId: ctx.orgId, name: req.body.name, prefix: secret.slice(0, 10), keyHash: sha256(secret), scopes: req.body.scopes, expiresAt: req.body.expiresAt, createdBy: { id: ctx.userId, name: ctx.name } })
  await appendAudit({ actor: actorOf(ctx), action: "api_key.created", entity: { type: "api_key", id: String(k._id), label: req.body.name }, stepUp: true, ip: ctx.ip })
  created(res, { ...(k.toJSON() as object), secret })
})
sellerOrgRouter.delete("/api-keys/:id", requirePermission("settings:manage"), async (req, res) => {
  const ctx = ctxOf(req)
  const k = await ApiKey.findOneAndUpdate({ _id: String(req.params.id), orgId: ctx.orgId, revokedAt: null }, { revokedAt: new Date() }, { new: true })
  if (!k) throw notFound("API key")
  await appendAudit({ actor: actorOf(ctx), action: "api_key.revoked", entity: { type: "api_key", id: String(k._id), label: k.name }, ip: ctx.ip })
  ok(res, { id: String(k._id) })
})
const hookSchema = z.object({ url: zPublicHttpsUrl, events: z.array(z.enum(WEBHOOK_EVENTS as [string, ...string[]])).min(1), active: z.boolean().default(true) })
sellerOrgRouter.get("/webhooks", requirePermission("settings:manage"), async (req, res) => ok(res, await Webhook.find({ orgId: ctxOf(req).orgId }).sort({ createdAt: -1 })))
sellerOrgRouter.post("/webhooks", requirePermission("settings:manage"), validateBody(hookSchema), async (req, res) => {
  const ctx = ctxOf(req)
  try { await assertPublicUrl(req.body.url) } catch (e) { throw new AppError("VALIDATION_ERROR", (e as Error).message, [{ field: "url", message: (e as Error).message }]) }
  const secret = `whsec_${randomToken(24)}`
  const w = await Webhook.create({ ...req.body, orgId: ctx.orgId, secretEnc: encrypt(secret) })
  created(res, { ...(w.toJSON() as object), secret })
})
sellerOrgRouter.patch("/webhooks/:id", requirePermission("settings:manage"), validateBody(hookSchema.partial()), async (req, res) => {
  if (req.body.url) { try { await assertPublicUrl(req.body.url) } catch (e) { throw new AppError("VALIDATION_ERROR", (e as Error).message, [{ field: "url", message: (e as Error).message }]) } } const w = await Webhook.findOneAndUpdate({ _id: String(req.params.id), orgId: ctxOf(req).orgId }, req.body, { new: true }); if (!w) throw notFound("Webhook"); ok(res, w) })
sellerOrgRouter.delete("/webhooks/:id", requirePermission("settings:manage"), async (req, res) => { const w = await Webhook.findOneAndDelete({ _id: String(req.params.id), orgId: ctxOf(req).orgId }); if (!w) throw notFound("Webhook"); ok(res, { id: String(w._id) }) })
sellerOrgRouter.get("/payout-account", requirePermission("finance:read"), async (req, res) => { const o = await Organization.findById(ctxOf(req).orgId).lean(); const p = o?.payoutAccount; ok(res, p?.bankName ? { bankName: p.bankName, accountName: p.accountName, accountNumberMasked: p.accountNumberMasked, branch: p.branch, swiftCode: p.swiftCode, verified: p.verified } : null) })
/** Changing payout details resets verification (admin re-verifies) and requires step-up: a classic fraud vector. */
sellerOrgRouter.put("/payout-account", requirePermission("finance:write"), requireStepUp, validateBody(z.object({ bankName: z.string().trim().min(2).max(120), accountName: z.string().trim().min(2).max(120), accountNumber: z.string().trim().regex(/^[0-9A-Za-z-]{6,30}$/), branch: z.string().trim().min(2).max(120), swiftCode: z.string().trim().regex(/^[A-Z0-9]{8,11}$/).optional() })), async (req, res) => {
  const ctx = ctxOf(req)
  const b = req.body as { bankName: string; accountName: string; accountNumber: string; branch: string; swiftCode?: string }
  await Organization.updateOne({ _id: ctx.orgId }, { payoutAccount: { bankName: b.bankName, accountName: b.accountName, accountNumberEnc: encrypt(b.accountNumber), accountNumberMasked: `••••${b.accountNumber.slice(-4)}`, branch: b.branch, swiftCode: b.swiftCode, verified: false } })
  await Settlement.updateMany({ sellerOrgId: ctx.orgId, status: { $in: ["pending_approval", "approved"] } }, { status: "on_hold", holdReason: "Payout account changed; awaiting re-verification" })
  await appendAudit({ actor: actorOf(ctx), action: "payout_account.changed", entity: { type: "organization", id: ctx.orgId! }, stepUp: true, ip: ctx.ip })
  await notifyAdmins({ event: "compliance.notice", title: "Seller payout account changed", body: `Verify new account for org ${ctx.orgId}`, link: `/companies/${ctx.orgId}`, critical: true }, "finance:manage").catch(() => undefined)
  await notifyOrg(ctx.orgId!, { event: "compliance.notice", title: "Payout account changed", body: "If you did not make this change, contact support immediately.", critical: true }, "finance:read").catch(() => undefined)
  ok(res, { bankName: b.bankName, accountName: b.accountName, accountNumberMasked: `••••${b.accountNumber.slice(-4)}`, branch: b.branch, swiftCode: b.swiftCode, verified: false })
})
