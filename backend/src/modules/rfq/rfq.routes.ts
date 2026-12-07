import { Router } from "express"
import { z } from "zod"
import { AppError, invalidState, notFound } from "../../lib/errors.js"
import { created, ok } from "../../lib/http.js"
import { toMajor } from "../../lib/money.js"
import { withTransaction } from "../../lib/mongo.js"
import { paginate, type ListSpec } from "../../lib/query.js"
import { zDate, zId, zMoney, zText } from "../../lib/validators.js"
import { requirePermission } from "../../middleware/auth.js"
import { actorOf, ctxOf, type Ctx } from "../../middleware/context.js"
import { validateBody } from "../../middleware/validate.js"
import { appendAudit } from "../audit/audit.model.js"
import { nextNumber } from "../common/counter.model.js"
import { assertOwnFiles, fileRefs, shareFiles } from "../files/files.service.js"
import { Organization } from "../identity/models.js"
import { notifyOrg } from "../notifications/notify.js"
import { PriceRule } from "../pricing/pricing.models.js"
import { PurchaseOrder } from "../orders/order.models.js"
import { Quotation, RFQ } from "../commerce/models.js"
import { Branch } from "../identity/models.js"

type R = InstanceType<typeof RFQ>
type Q = InstanceType<typeof Quotation>

const LIST: ListSpec = { search: ["number", "title", "items.productName"], filters: { status: { path: "status" } }, sort: { createdAt: "createdAt", closesAt: "closesAt" }, defaultSort: "-createdAt", dateField: "createdAt" }

const totals = (items: { unitPrice: number; quantity?: number | null; taxRate?: number | null }[]) => {
  const subtotal = items.reduce((a, i) => a + i.unitPrice * (i.quantity ?? 0), 0)
  const tax = items.reduce((a, i) => a + Math.round((i.unitPrice * (i.quantity ?? 0) * (i.taxRate ?? 13)) / 100), 0)
  return { subtotal, tax, total: subtotal + tax }
}

async function rfqDTO(r: R, viewer: "buyer" | "seller", sellerOrgId?: string) {
  const quotes = await Quotation.find({ rfqId: r._id, ...(viewer === "seller" ? { sellerOrgId } : {}) }).sort({ total: 1 })
  const files = await fileRefs(r.attachmentIds)
  const j = r.toJSON() as Record<string, unknown>
  return {
    ...j, ...(viewer === "seller" ? { supplierIds: undefined } : {}),
    attachments: r.attachmentIds.map((id) => files.get(String(id))).filter(Boolean),
    quotations: quotes.map((q) => quoteDTO(q)),
    quotationCount: viewer === "buyer" ? quotes.length : undefined,
  }
}

const quoteDTO = (q: Q) => ({ ...(q.toJSON() as object), lowest: undefined })

function assertOpen(r: R) {
  if (r.status !== "open") throw invalidState(`RFQ is ${r.status}`)
  if (r.closesAt < new Date()) throw invalidState("RFQ has closed")
}

/* ------------------------------- Buyer side ------------------------------- */
export const buyerRfqRouter = Router()
const rfqInput = z.object({
  title: z.string().trim().min(3).max(200), branchId: zId.optional(),
  items: z.array(z.object({ productId: zId.optional(), productName: z.string().trim().min(2).max(200), genericName: z.string().max(200).optional(), strength: z.string().max(60).optional(), dosageForm: z.string().max(60).optional(), quantity: z.number().int().min(1).max(10_000_000), unit: z.string().max(30).optional(), targetPrice: zMoney.optional(), notes: zText(500).optional() })).min(1).max(100),
  supplierIds: z.array(zId).max(50).default([]), visibility: z.enum(["invited", "open"]).default("invited"),
  deliveryBy: zDate.optional(), closesAt: zDate, paymentTerms: zText(500).optional(), notes: zText(2000).optional(), attachmentIds: z.array(zId).max(10).default([]),
})
const ownRfq = async (ctx: Ctx, id: string) => { const r = await RFQ.findOne({ _id: id, buyerOrgId: ctx.orgId }); if (!r) throw notFound("RFQ"); return r }

buyerRfqRouter.get("/", requirePermission("rfq:read"), async (req, res) => { const ctx = ctxOf(req); const { items, meta } = await paginate(RFQ, req.query as Record<string, unknown>, LIST, { buyerOrgId: ctx.orgId }); ok(res, await Promise.all(items.map((r) => rfqDTO(r, "buyer"))), meta) })
buyerRfqRouter.get("/:id", requirePermission("rfq:read"), async (req, res) => ok(res, await rfqDTO(await ownRfq(ctxOf(req), String(req.params.id)), "buyer")))
buyerRfqRouter.get("/:id/quotations", requirePermission("rfq:read"), async (req, res) => { const r = await ownRfq(ctxOf(req), String(req.params.id)); ok(res, (await Quotation.find({ rfqId: r._id }).sort({ total: 1 })).map(quoteDTO)) })
buyerRfqRouter.post("/", requirePermission("rfq:manage"), validateBody(rfqInput), async (req, res) => {
  const ctx = ctxOf(req)
  const b = req.body as z.infer<typeof rfqInput>
  if (b.closesAt <= new Date()) throw new AppError("VALIDATION_ERROR", "Closing date must be in the future", [{ field: "closesAt", message: "Must be in the future" }])
  await assertOwnFiles(ctx, b.attachmentIds)
  if (b.supplierIds.length && (await Organization.countDocuments({ _id: { $in: b.supplierIds }, kind: "seller", status: "verified" })) !== b.supplierIds.length) throw notFound("Supplier")
  const buyer = await Organization.findById(ctx.orgId).select("legalName type")
  const r = await RFQ.create({ ...b, number: await nextNumber("RFQ"), buyerOrgId: ctx.orgId, buyer: { name: buyer?.legalName, type: buyer?.type }, createdBy: { id: ctx.userId, name: ctx.name } })
  created(res, await rfqDTO(r, "buyer"))
})
buyerRfqRouter.patch("/:id", requirePermission("rfq:manage"), validateBody(rfqInput.partial()), async (req, res) => {
  const ctx = ctxOf(req)
  const b = req.body as Partial<z.infer<typeof rfqInput>>
  const r = await ownRfq(ctx, String(req.params.id))
  if (r.status !== "draft") throw invalidState("Only draft RFQs can be edited")
  // Same checks as creation: attachments must be the buyer's own files and suppliers must be verified sellers.
  if (b.closesAt && b.closesAt <= new Date()) throw new AppError("VALIDATION_ERROR", "Closing date must be in the future", [{ field: "closesAt", message: "Must be in the future" }])
  if (b.attachmentIds) await assertOwnFiles(ctx, b.attachmentIds)
  if (b.supplierIds?.length && (await Organization.countDocuments({ _id: { $in: b.supplierIds }, kind: "seller", status: "verified" })) !== new Set(b.supplierIds).size) throw notFound("Supplier")
  if (b.branchId && !(await Branch.exists({ _id: b.branchId, orgId: ctx.orgId }))) throw notFound("Branch")
  r.set(b)
  await r.save()
  ok(res, await rfqDTO(r, "buyer"))
})
buyerRfqRouter.post("/:id/publish", requirePermission("rfq:manage"), async (req, res) => {
  const ctx = ctxOf(req)
  const r = await ownRfq(ctx, String(req.params.id))
  if (r.status !== "draft") throw invalidState("RFQ already published")
  if (r.visibility === "invited" && !r.supplierIds.length) throw new AppError("VALIDATION_ERROR", "Invite at least one supplier or make the RFQ open")
  r.status = "open"
  await r.save()
  for (const sid of r.supplierIds) { await shareFiles(r.attachmentIds, String(sid), ctx.orgId); await notifyOrg(String(sid), { event: "rfq.new", title: `New RFQ: ${r.title}`, body: `${r.buyer?.name} · closes ${r.closesAt.toDateString()}`, link: `/rfqs/${r._id}` }, "rfq:read").catch(() => undefined) }
  await appendAudit({ actor: actorOf(ctx), action: "rfq.published", entity: { type: "rfq", id: String(r._id), label: r.number }, ip: ctx.ip })
  ok(res, await rfqDTO(r, "buyer"))
})
buyerRfqRouter.post("/:id/cancel", requirePermission("rfq:manage"), validateBody(z.object({ reason: z.string().trim().min(3).max(1000) })), async (req, res) => {
  const r = await ownRfq(ctxOf(req), String(req.params.id))
  if (!["draft", "open"].includes(r.status)) throw invalidState(`RFQ is ${r.status}`)
  r.status = "cancelled"
  r.cancelReason = req.body.reason
  await r.save()
  await Quotation.updateMany({ rfqId: r._id, status: { $in: ["submitted", "countered", "revised"] } }, { status: "rejected", rejectionReason: "RFQ cancelled" })
  ok(res, await rfqDTO(r, "buyer"))
})
buyerRfqRouter.post("/:id/negotiation", requirePermission("rfq:manage"), validateBody(z.object({ supplierId: zId, message: z.string().trim().min(1).max(2000) })), async (req, res) => {
  const ctx = ctxOf(req)
  const r = await ownRfq(ctx, String(req.params.id))
  const q = await Quotation.findOne({ rfqId: r._id, sellerOrgId: req.body.supplierId })
  if (!q) throw notFound("Quotation")
  q.messages.push({ side: "buyer", author: ctx.name, message: req.body.message, at: new Date() })
  await q.save()
  await notifyOrg(req.body.supplierId, { event: "quotation.new", title: `Message on ${r.number}`, body: req.body.message.slice(0, 140), link: `/rfqs/${r._id}` }, "rfq:read").catch(() => undefined)
  ok(res, quoteDTO(q))
})
const ownQuote = async (ctx: Ctx, rfqId: string, qid: string) => {
  const r = await ownRfq(ctx, rfqId)
  const q = await Quotation.findOne({ _id: qid, rfqId: r._id })
  if (!q) throw notFound("Quotation")
  return { r, q }
}
buyerRfqRouter.post("/:id/quotations/:qid/counter", requirePermission("rfq:manage"), validateBody(z.object({ items: z.array(z.object({ rfqItemId: zId, unitPrice: zMoney })).min(1).max(100), message: z.string().trim().min(1).max(2000) })), async (req, res) => {
  const ctx = ctxOf(req)
  const { r, q } = await ownQuote(ctx, String(req.params.id), String(req.params.qid))
  assertOpen(r)
  if (!["submitted", "revised"].includes(q.status) || q.validUntil < new Date()) throw invalidState("Quotation cannot be countered")
  q.history.push({ version: q.version, by: "buyer", items: req.body.items, message: req.body.message, at: new Date() })
  q.status = "countered"
  q.messages.push({ side: "buyer", author: ctx.name, message: req.body.message, at: new Date() })
  await q.save()
  await notifyOrg(String(q.sellerOrgId), { event: "quotation.new", title: `Counteroffer on ${r.number}`, body: req.body.message.slice(0, 140), link: `/rfqs/${r._id}` }, "rfq:read").catch(() => undefined)
  ok(res, quoteDTO(q))
})
buyerRfqRouter.post("/:id/quotations/:qid/reject", requirePermission("rfq:manage"), validateBody(z.object({ reason: z.string().trim().min(3).max(1000) })), async (req, res) => {
  const { q } = await ownQuote(ctxOf(req), String(req.params.id), String(req.params.qid))
  if (["accepted", "rejected", "withdrawn"].includes(q.status)) throw invalidState(`Quotation is ${q.status}`)
  q.status = "rejected"
  q.rejectionReason = req.body.reason
  await q.save()
  ok(res, quoteDTO(q))
})
/** Accept → award RFQ, create a negotiated price rule for this buyer, and a draft PO priced by the engine. */
buyerRfqRouter.post("/:id/quotations/:qid/accept", requirePermission("rfq:manage"), async (req, res) => {
  const ctx = ctxOf(req)
  const { r, q } = await ownQuote(ctx, String(req.params.id), String(req.params.qid))
  if (!["open", "closed"].includes(r.status)) throw invalidState(`RFQ is ${r.status}`)
  if (!["submitted", "revised"].includes(q.status)) throw invalidState("Only current quotations can be accepted")
  if (q.validUntil < new Date()) throw invalidState("Quotation has expired")
  const out = await withTransaction(async (s) => {
    q.status = "accepted"
    await q.save({ session: s })
    await Quotation.updateMany({ rfqId: r._id, _id: { $ne: q._id }, status: { $in: ["submitted", "countered", "revised"] } }, { status: "rejected", rejectionReason: "Another quotation was accepted" }, { session: s })
    r.status = "awarded"
    r.awardedQuotationId = q._id
    await r.save({ session: s })
    // Negotiated prices are created as rules: the pricing engine (not the client) applies them.
    for (const it of q.items) {
      if (!it.productId) continue
      await PriceRule.create([{ orgId: q.sellerOrgId, productId: it.productId, type: "negotiated", customerId: ctx.orgId, tiers: [{ minQty: 1, unitPrice: it.unitPrice }], effectiveFrom: new Date(), effectiveTo: q.validUntil, priority: 50, name: `RFQ ${r.number}`, reason: `Quotation ${q.number}` }], { session: s })
    }
    const branch = r.branchId ?? (await Branch.findOne({ orgId: ctx.orgId, status: "active" }).sort({ isDefault: -1 }).session(s))?._id
    const lines = q.items.filter((i) => i.productId).map((i) => { const ri = i.rfqItemId ? r.items.id(i.rfqItemId) : undefined; const t = totals([{ unitPrice: i.unitPrice, quantity: i.quantity ?? ri?.quantity, taxRate: i.taxRate }]); return { productId: i.productId, productName: ri?.productName, supplierId: q.sellerOrgId, supplierName: q.supplier?.name, quantity: i.quantity ?? ri?.quantity, unitPrice: i.unitPrice, taxRate: i.taxRate, tax: t.tax, total: t.total } })
    const t = totals(q.items.map((i) => ({ unitPrice: i.unitPrice, quantity: i.quantity, taxRate: i.taxRate })))
    const [po] = await PurchaseOrder.create([{ number: await nextNumber("PO", s), buyerOrgId: ctx.orgId, branchId: branch, source: "rfq", rfqId: r._id, items: lines, subtotal: t.subtotal, tax: t.tax, total: t.total, requestedBy: { id: ctx.userId, name: ctx.name }, status: "draft", notes: `From ${r.number} / ${q.number}` }], { session: s })
    await appendAudit({ actor: actorOf(ctx), action: "quotation.accepted", entity: { type: "quotation", id: String(q._id), label: q.number }, changes: [{ field: "total", from: null, to: toMajor(q.total) }], ip: ctx.ip }, s)
    return po
  })
  await notifyOrg(String(q.sellerOrgId), { event: "quotation.new", title: `Quotation ${q.number} accepted`, body: `${r.buyer?.name} accepted your quotation for ${r.title}.`, link: `/rfqs/${r._id}` }, "rfq:read").catch(() => undefined)
  ok(res, { purchaseOrder: { id: String(out._id), number: out.number } })
})

/* ------------------------------- Seller side ------------------------------- */
export const sellerRfqRouter = Router()
const visibleTo = (ctx: Ctx) => ({ status: { $in: ["open", "closed", "awarded"] }, $or: [{ visibility: "open" }, { supplierIds: ctx.orgId }] })
const seenRfq = async (ctx: Ctx, id: string) => { const r = await RFQ.findOne({ _id: id, ...visibleTo(ctx) }); if (!r) throw notFound("RFQ"); return r }

sellerRfqRouter.get("/", requirePermission("rfq:read"), async (req, res) => { const ctx = ctxOf(req); const { items, meta } = await paginate(RFQ, req.query as Record<string, unknown>, LIST, visibleTo(ctx)); ok(res, await Promise.all(items.map((r) => rfqDTO(r, "seller", ctx.orgId))), meta) })
sellerRfqRouter.get("/:id", requirePermission("rfq:read"), async (req, res) => { const ctx = ctxOf(req); ok(res, await rfqDTO(await seenRfq(ctx, String(req.params.id)), "seller", ctx.orgId)) })
const quoteInput = z.object({ items: z.array(z.object({ rfqItemId: zId, productId: zId.optional(), unitPrice: zMoney, quantity: z.number().int().min(1).optional(), taxRate: z.number().min(0).max(100).default(13), leadTimeDays: z.number().int().min(0).max(365).optional(), notes: zText(500).optional() })).min(1).max(100), validUntil: zDate, terms: zText(2000).optional(), message: zText(2000).optional() })
sellerRfqRouter.post("/:id/quotations", requirePermission("rfq:write"), validateBody(quoteInput), async (req, res) => {
  const ctx = ctxOf(req)
  const r = await seenRfq(ctx, String(req.params.id))
  assertOpen(r)
  const b = req.body as z.infer<typeof quoteInput>
  if (b.validUntil <= new Date()) throw new AppError("VALIDATION_ERROR", "Validity must be in the future")
  for (const i of b.items) { if (!r.items.id(i.rfqItemId)) throw notFound("RFQ item"); if (i.productId) { const { Product } = await import("../catalog/catalog.models.js"); if (!(await Product.exists({ _id: i.productId, orgId: ctx.orgId }))) throw notFound("Product") } }
  const items = b.items.map((i) => ({ ...i, quantity: i.quantity ?? r.items.id(i.rfqItemId)!.quantity }))
  const existing = await Quotation.findOne({ rfqId: r._id, sellerOrgId: ctx.orgId })
  const seller = await Organization.findById(ctx.orgId).select("legalName")
  let q: Q
  if (existing) {
    if (["accepted", "rejected", "withdrawn"].includes(existing.status)) throw invalidState(`Your quotation is ${existing.status}`)
    existing.history.push({ version: existing.version, by: "seller", items: existing.items, message: b.message, at: new Date() })
    existing.set({ items, ...totals(items), validUntil: b.validUntil, terms: b.terms, status: "revised", version: existing.version + 1 })
    if (b.message) existing.messages.push({ side: "seller", author: ctx.name, message: b.message, at: new Date() })
    q = await existing.save()
  } else q = await Quotation.create({ number: await nextNumber("QUO"), rfqId: r._id, sellerOrgId: ctx.orgId, buyerOrgId: r.buyerOrgId, supplier: { name: seller?.legalName }, items, ...totals(items), validUntil: b.validUntil, terms: b.terms, messages: b.message ? [{ side: "seller", author: ctx.name, message: b.message }] : [] })
  await notifyOrg(String(r.buyerOrgId), { event: "quotation.new", title: `Quotation received for ${r.number}`, body: `${seller?.legalName}: NPR ${q.total / 100}`, link: `/account/rfqs/${r._id}` }, "rfq:read").catch(() => undefined)
  created(res, quoteDTO(q))
})
sellerRfqRouter.post("/:id/negotiation", requirePermission("rfq:write"), validateBody(z.object({ message: z.string().trim().min(1).max(2000) })), async (req, res) => {
  const ctx = ctxOf(req)
  const r = await seenRfq(ctx, String(req.params.id))
  const q = await Quotation.findOne({ rfqId: r._id, sellerOrgId: ctx.orgId })
  if (!q) throw invalidState("Submit a quotation first")
  q.messages.push({ side: "seller", author: ctx.name, message: req.body.message, at: new Date() })
  await q.save()
  ok(res, quoteDTO(q))
})
sellerRfqRouter.post("/:id/quotations/withdraw", requirePermission("rfq:write"), async (req, res) => {
  const ctx = ctxOf(req)
  const q = await Quotation.findOneAndUpdate({ rfqId: String(req.params.id), sellerOrgId: ctx.orgId, status: { $in: ["submitted", "countered", "revised"] } }, { status: "withdrawn" }, { new: true })
  if (!q) throw invalidState("Nothing to withdraw")
  ok(res, quoteDTO(q))
})
