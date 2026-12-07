import { Router } from "express"
import { z } from "zod"
import { AppError, invalidState, notFound } from "../../lib/errors.js"
import { created, ok } from "../../lib/http.js"
import { toMajor } from "../../lib/money.js"
import { withTransaction } from "../../lib/mongo.js"
import { paginate } from "../../lib/query.js"
import { zDate, zId, zMoney } from "../../lib/validators.js"
import { requirePermission } from "../../middleware/auth.js"
import { actorOf, ctxOf, type Ctx } from "../../middleware/context.js"
import { validateBody } from "../../middleware/validate.js"
import { appendAudit } from "../audit/audit.model.js"
import { Product } from "../catalog/catalog.models.js"
import { Organization } from "../identity/models.js"
import { getSettings } from "../settings/settings.model.js"
import { quoteLine } from "./engine.js"
import { PriceHistory, PriceRule, Promotion } from "./pricing.models.js"

/* ------------------------------- Price rules ------------------------------- */
const tier = z.object({ minQty: z.number().int().min(1), maxQty: z.number().int().min(1).optional(), unitPrice: zMoney })
const ruleSchema = z.object({
  name: z.string().trim().min(2).max(120), type: z.enum(["standard", "quantity_tier", "buyer_category", "contract", "negotiated"]),
  productId: zId, variantId: zId.optional(), buyerCategory: z.enum(["pharmacy", "hospital", "clinic", "distributor", "wholesaler"]).optional(),
  customerId: zId.optional(), contractId: zId.optional(), tiers: z.array(tier).min(1).max(20),
  minOrderQty: z.number().int().min(1).optional(), maxOrderQty: z.number().int().min(1).optional(),
  effectiveFrom: zDate, effectiveTo: zDate.optional(), priority: z.number().int().min(0).max(100).default(10), reason: z.string().trim().max(500).optional(),
}).superRefine((v, c) => {
  if (v.type === "buyer_category" && !v.buyerCategory) c.addIssue({ code: "custom", path: ["buyerCategory"], message: "Select a buyer category" })
  if ((v.type === "negotiated" || v.type === "contract") && !v.customerId) c.addIssue({ code: "custom", path: ["customerId"], message: "Select a customer" })
  if (v.effectiveTo && v.effectiveTo <= v.effectiveFrom) c.addIssue({ code: "custom", path: ["effectiveTo"], message: "Must be after start date" })
  const t = [...v.tiers].sort((a, b) => a.minQty - b.minQty)
  if (!t.every((x, i) => i === 0 || x.minQty > (t[i - 1].maxQty ?? t[i - 1].minQty))) c.addIssue({ code: "custom", path: ["tiers"], message: "Quantity tiers must not overlap" })
  if (t.some((x) => x.maxQty != null && x.maxQty < x.minQty)) c.addIssue({ code: "custom", path: ["tiers"], message: "Tier max must be ≥ min" })
})

async function validateRule(ctx: Ctx, b: z.infer<typeof ruleSchema>) {
  const p = await Product.findOne({ _id: b.productId, orgId: ctx.orgId })
  if (!p) throw notFound("Product")
  if (b.variantId && !p.variants.some((v) => String(v._id) === b.variantId)) throw notFound("Variant")
  const mrp = b.variantId ? p.variants.find((v) => String(v._id) === b.variantId)?.mrp : p.mrp
  if (mrp != null && b.tiers.some((t) => t.unitPrice > mrp)) throw new AppError("VALIDATION_ERROR", `Prices cannot exceed MRP (${mrp / 100})`, [{ field: "tiers", message: "Above MRP" }])
  if (b.customerId && !(await Organization.exists({ _id: b.customerId, kind: "buyer" }))) throw notFound("Customer")
  if (b.contractId) { const { Contract } = await import("../commerce/models.js"); if (!(await Contract.exists({ _id: b.contractId, sellerOrgId: ctx.orgId }))) throw notFound("Contract") }
  return p
}

/** Batched: one product query and one customer query for a whole page of rules. */
async function ruleDTOs(rs: InstanceType<typeof PriceRule>[]) {
  const [ps, cs] = await Promise.all([
    Product.find({ _id: { $in: rs.map((r) => r.productId) } }).select("name sku").lean(),
    Organization.find({ _id: { $in: rs.map((r) => r.customerId).filter(Boolean) } }).select("legalName").lean(),
  ])
  const pBy = new Map(ps.map((p) => [String(p._id), p])), cBy = new Map(cs.map((c) => [String(c._id), c]))
  return rs.map((r) => {
    const p = pBy.get(String(r.productId)), c = r.customerId ? cBy.get(String(r.customerId)) : undefined
    return { ...(r.toJSON() as object), product: p ? { id: String(p._id), name: p.name, sku: p.sku } : undefined, customer: c ? { id: String(c._id), name: c.legalName } : undefined }
  })
}
const ruleDTO = async (r: InstanceType<typeof PriceRule>) => {
  const [p, c] = await Promise.all([Product.findById(r.productId).select("name sku").lean(), r.customerId ? Organization.findById(r.customerId).select("legalName").lean() : null])
  return { ...(r.toJSON() as object), product: p ? { id: String(p._id), name: p.name, sku: p.sku } : undefined, customer: c ? { id: String(c._id), name: c.legalName } : undefined }
}

export const pricingRouter = Router()
pricingRouter.get("/rules", requirePermission("pricing:read"), async (req, res) => {
  const q = req.query as Record<string, string>
  const now = new Date()
  const scope: Record<string, unknown> = { orgId: ctxOf(req).orgId }
  if (q.status === "active") Object.assign(scope, { deactivatedAt: null, effectiveFrom: { $lte: now }, $or: [{ effectiveTo: null }, { effectiveTo: { $gte: now } }] })
  if (q.status === "scheduled") Object.assign(scope, { deactivatedAt: null, effectiveFrom: { $gt: now } })
  if (q.status === "expired") Object.assign(scope, { deactivatedAt: null, effectiveTo: { $lt: now } })
  if (q.status === "inactive") Object.assign(scope, { deactivatedAt: { $ne: null } })
  const { items, meta } = await paginate(PriceRule, { ...q, status: undefined }, { search: ["name"], filters: { type: { path: "type" }, productId: { path: "productId", type: "id" }, customerId: { path: "customerId", type: "id" } }, sort: { effectiveFrom: "effectiveFrom", priority: "priority", createdAt: "createdAt" } }, scope)
  ok(res, await ruleDTOs(items), meta)
})
pricingRouter.get("/rules/:id", requirePermission("pricing:read"), async (req, res) => {
  const r = await PriceRule.findOne({ _id: String(req.params.id), orgId: ctxOf(req).orgId })
  if (!r) throw notFound("Price rule")
  ok(res, await ruleDTO(r))
})
pricingRouter.post("/rules", requirePermission("pricing:write"), validateBody(ruleSchema), async (req, res) => {
  const ctx = ctxOf(req)
  const b = req.body as z.infer<typeof ruleSchema>
  const p = await validateRule(ctx, b)
  const { reason, ...data } = b
  const r = await PriceRule.create({ ...data, orgId: ctx.orgId })
  await PriceHistory.create({ orgId: ctx.orgId, productId: p._id, ruleId: r._id, previousPrice: p.wholesalePrice, newPrice: b.tiers[0].unitPrice, changedBy: { id: ctx.userId, name: ctx.name }, reason: reason ?? `Rule "${b.name}" created`, effectiveFrom: b.effectiveFrom })
  await appendAudit({ actor: actorOf(ctx), action: "price_rule.created", entity: { type: "price_rule", id: String(r._id), label: r.name }, reason, ip: ctx.ip })
  created(res, await ruleDTO(r))
})
/** Revisions never mutate a rule that may have priced orders: the old rule is closed and a new version linked to it. */
pricingRouter.post("/rules/:id/revise", requirePermission("pricing:write"), validateBody(ruleSchema), async (req, res) => {
  const ctx = ctxOf(req)
  const b = req.body as z.infer<typeof ruleSchema>
  await validateRule(ctx, b)
  const next = await withTransaction(async (s) => {
    const old = await PriceRule.findOne({ _id: String(req.params.id), orgId: ctx.orgId, deactivatedAt: null }).session(s)
    if (!old) throw notFound("Active price rule")
    if (String(old.productId) !== b.productId) throw new AppError("VALIDATION_ERROR", "A revision must keep the same product")
    const cutover = b.effectiveFrom > new Date() ? b.effectiveFrom : new Date()
    old.effectiveTo = new Date(+cutover - 1)
    await old.save({ session: s })
    const { reason, ...data } = b
    const [r] = await PriceRule.create([{ ...data, effectiveFrom: cutover, orgId: ctx.orgId, previousRuleId: old._id }], { session: s })
    await PriceHistory.create([{ orgId: ctx.orgId, productId: r.productId, ruleId: r._id, previousPrice: old.tiers[0]?.unitPrice, newPrice: r.tiers[0]?.unitPrice, changedBy: { id: ctx.userId, name: ctx.name }, reason: reason ?? "Rule revised", effectiveFrom: cutover }], { session: s })
    await appendAudit({ actor: actorOf(ctx), action: "price_rule.revised", entity: { type: "price_rule", id: String(r._id), label: r.name }, changes: [{ field: "unitPrice", from: toMajor(old.tiers[0]?.unitPrice), to: toMajor(r.tiers[0]?.unitPrice) }], reason, ip: ctx.ip }, s)
    return r
  })
  ok(res, await ruleDTO(next))
})
pricingRouter.post("/rules/:id/deactivate", requirePermission("pricing:write"), validateBody(z.object({ reason: z.string().trim().min(3).max(500) })), async (req, res) => {
  const ctx = ctxOf(req)
  const r = await PriceRule.findOneAndUpdate({ _id: String(req.params.id), orgId: ctx.orgId, deactivatedAt: null }, { deactivatedAt: new Date() }, { new: true })
  if (!r) throw notFound("Active price rule")
  await appendAudit({ actor: actorOf(ctx), action: "price_rule.deactivated", entity: { type: "price_rule", id: String(r._id), label: r.name }, reason: req.body.reason, ip: ctx.ip })
  ok(res, await ruleDTO(r))
})
pricingRouter.get("/history", requirePermission("pricing:read"), async (req, res) => {
  const { items, meta } = await paginate(PriceHistory, req.query as Record<string, unknown>, { filters: { productId: { path: "productId", type: "id" } }, dateField: "createdAt" }, { orgId: ctxOf(req).orgId })
  const ps = await Product.find({ _id: { $in: items.map((i) => i.productId) } }).select("name sku").lean()
  const by = new Map(ps.map((p) => [String(p._id), p]))
  ok(res, items.map((h) => ({ ...(h.toJSON() as object), product: { id: String(h.productId), name: by.get(String(h.productId))?.name, sku: by.get(String(h.productId))?.sku } })), meta)
})

/* ------------------------------- Promotions ------------------------------- */
const promoSchema = z.object({
  name: z.string().trim().min(3).max(120), code: z.string().regex(/^[A-Z0-9_-]*$/).max(30).optional(),
  type: z.enum(["percentage", "fixed_amount", "quantity_discount", "buy_x_get_y", "bulk_order"]),
  campaign: z.enum(["general", "festival", "seasonal", "new_product", "customer_specific", "contractual"]).default("general"),
  value: z.number().min(0).optional(), minQty: z.number().int().min(1).optional(), buyQty: z.number().int().min(1).optional(), getQty: z.number().int().min(1).optional(),
  freeProductId: zId.optional(), minOrderValue: zMoney.optional(), maxDiscount: zMoney.optional(),
  productIds: z.array(zId).min(1).max(200), buyerCategories: z.array(z.string()).max(10).default([]), customerIds: z.array(zId).max(200).default([]),
  startsAt: zDate, endsAt: zDate, usageLimit: z.number().int().min(1).optional(),
}).superRefine((v, c) => {
  if (v.endsAt <= v.startsAt) c.addIssue({ code: "custom", path: ["endsAt"], message: "End must be after start" })
  if (["percentage", "quantity_discount", "bulk_order"].includes(v.type) && !(v.value && v.value > 0 && v.value <= 100)) c.addIssue({ code: "custom", path: ["value"], message: "Enter a percentage between 0 and 100" })
  if (v.type === "fixed_amount" && !(v.value && v.value > 0)) c.addIssue({ code: "custom", path: ["value"], message: "Enter the discount value" })
  if (v.type === "buy_x_get_y" && !(v.buyQty && v.getQty)) c.addIssue({ code: "custom", path: ["getQty"], message: "Enter buy and get quantities" })
  if (v.type === "quantity_discount" && !v.minQty) c.addIssue({ code: "custom", path: ["minQty"], message: "Enter minimum quantity" })
  if (v.type === "bulk_order" && !v.minOrderValue) c.addIssue({ code: "custom", path: ["minOrderValue"], message: "Enter minimum order value" })
  if (v.campaign === "customer_specific" && !v.customerIds.length) c.addIssue({ code: "custom", path: ["customerIds"], message: "Select at least one customer" })
})

/** Compliance checks: no promotions on controlled/narcotic products; discount must respect the platform cap. */
async function promoWarnings(ctx: Ctx, b: z.infer<typeof promoSchema>) {
  const products = await Product.find({ _id: { $in: b.productIds }, orgId: ctx.orgId }).select("name prescriptionClass wholesalePrice").lean()
  if (products.length !== new Set(b.productIds).size) throw notFound("Product")
  const regulated = products.filter((p) => ["controlled", "narcotic"].includes(p.prescriptionClass))
  if (regulated.length) throw new AppError("VALIDATION_ERROR", `Promotions are not allowed on controlled or narcotic products: ${regulated.map((p) => p.name).join(", ")}`, [{ field: "productIds", message: "Regulated products" }])
  const cap = (await getSettings()).policies?.maxDiscountPct ?? 100
  const warnings: string[] = []
  if (["percentage", "quantity_discount", "bulk_order"].includes(b.type) && (b.value ?? 0) > cap) throw new AppError("VALIDATION_ERROR", `Discount exceeds the platform cap of ${cap}%`, [{ field: "value", message: `Max ${cap}%` }])
  if (b.type === "fixed_amount") for (const p of products) if ((b.value ?? 0) * 100 > (p.wholesalePrice * cap) / 100) warnings.push(`${p.name}: fixed discount exceeds ${cap}% of price and will be capped`)
  if (b.type === "buy_x_get_y" && b.getQty! / (b.buyQty! + b.getQty!) * 100 > cap) warnings.push(`Free-goods ratio exceeds the ${cap}% cap; free quantity will be limited`)
  if (products.some((p) => p.prescriptionClass === "prescription")) warnings.push("Includes prescription products: promotion is visible only to eligible licensed buyers")
  return warnings
}

const promoStatus = (startsAt: Date) => (startsAt > new Date() ? "scheduled" : "active")
export const promotionsRouter = Router()
promotionsRouter.get("/", requirePermission("promotions:read"), async (req, res) => {
  const { items, meta } = await paginate(Promotion, req.query as Record<string, unknown>, { search: ["name", "code"], filters: { status: { path: "status" }, type: { path: "type" }, campaign: { path: "campaign" }, productId: { path: "productIds", type: "id" } }, sort: { startsAt: "startsAt", endsAt: "endsAt", createdAt: "createdAt" } }, { orgId: ctxOf(req).orgId })
  ok(res, items, meta)
})
promotionsRouter.get("/:id", requirePermission("promotions:read"), async (req, res) => { const p = await Promotion.findOne({ _id: String(req.params.id), orgId: ctxOf(req).orgId }); if (!p) throw notFound("Promotion"); ok(res, p) })
promotionsRouter.post("/preview", requirePermission("promotions:read"), validateBody(z.object({ promotion: promoSchema.innerType().partial().extend({ productIds: z.array(zId).min(1).max(20), type: promoSchema.innerType().shape.type }), quantity: z.number().int().min(1).max(100000).default(10) })), async (req, res) => {
  const ctx = ctxOf(req)
  const b = req.body.promotion
  const products = await Product.find({ _id: { $in: b.productIds }, orgId: ctx.orgId })
  const cap = (await getSettings()).policies?.maxDiscountPct ?? 100
  const now = new Date()
  const lines = products.map((p) => {
    const q = quoteLine({ productId: String(p._id), prescriptionClass: p.prescriptionClass, basePrice: p.wholesalePrice, mrp: p.mrp ?? null, minOrderQty: 1, maxOrderQty: null, taxRate: p.tax?.rate ?? 0, taxInclusive: !!p.tax?.inclusive, taxable: p.tax?.taxable !== false, quantity: req.body.quantity, at: now, maxDiscountPct: cap }, [], [{ id: "preview", name: b.name ?? "Preview", type: b.type, value: b.value ?? null, minQty: b.minQty ?? null, buyQty: b.buyQty ?? null, getQty: b.getQty ?? null, maxDiscount: b.maxDiscount ?? null, minOrderValue: b.minOrderValue ?? null, buyerCategories: [], customerIds: [], startsAt: new Date(+now - 1000), endsAt: new Date(+now + 864e5), usageLimit: null, usedCount: 0, status: "active" }])
    return { productId: String(p._id), name: p.name, quantity: req.body.quantity, unitPrice: toMajor(q.unitPrice), lineSubtotal: toMajor(q.lineSubtotal), discount: toMajor(q.discount), freeQty: q.freeQty, total: toMajor(q.total), warnings: q.warnings }
  })
  ok(res, { lines, maxDiscountPct: cap })
})
promotionsRouter.post("/", requirePermission("promotions:write"), validateBody(promoSchema), async (req, res) => {
  const ctx = ctxOf(req)
  const warnings = await promoWarnings(ctx, req.body)
  if (req.body.code && (await Promotion.exists({ orgId: ctx.orgId, code: req.body.code, status: { $in: ["active", "scheduled", "pending_approval"] } }))) throw new AppError("CONFLICT", "Promotion code already in use", [{ field: "code", message: "In use" }])
  const p = await Promotion.create({ ...req.body, orgId: ctx.orgId, status: promoStatus(req.body.startsAt), complianceWarnings: warnings })
  await appendAudit({ actor: actorOf(ctx), action: "promotion.created", entity: { type: "promotion", id: String(p._id), label: p.name }, ip: ctx.ip })
  created(res, p)
})
promotionsRouter.patch("/:id", requirePermission("promotions:write"), validateBody(promoSchema), async (req, res) => {
  const ctx = ctxOf(req)
  const p = await Promotion.findOne({ _id: String(req.params.id), orgId: ctx.orgId })
  if (!p) throw notFound("Promotion")
  if (p.usedCount > 0 && p.status === "active") throw invalidState("A promotion that has been used cannot be edited. End it and create a new one.")
  p.set({ ...req.body, complianceWarnings: await promoWarnings(ctx, req.body), status: ["paused", "rejected"].includes(p.status) ? p.status : promoStatus(req.body.startsAt) })
  await p.save()
  await appendAudit({ actor: actorOf(ctx), action: "promotion.updated", entity: { type: "promotion", id: String(p._id), label: p.name }, ip: ctx.ip })
  ok(res, p)
})
for (const [action, from, to] of [["pause", ["active", "scheduled"], "paused"], ["resume", ["paused"], null]] as const) {
  promotionsRouter.post(`/:id/${action}`, requirePermission("promotions:write"), async (req, res) => {
    const ctx = ctxOf(req)
    const p = await Promotion.findOne({ _id: String(req.params.id), orgId: ctx.orgId })
    if (!p) throw notFound("Promotion")
    if (!(from as readonly string[]).includes(p.status)) throw invalidState(`Cannot ${action} a ${p.status} promotion`)
    if (action === "resume" && p.endsAt < new Date()) throw invalidState("Promotion has ended")
    p.status = (to ?? promoStatus(p.startsAt)) as typeof p.status
    await p.save()
    await appendAudit({ actor: actorOf(ctx), action: `promotion.${action}d`, entity: { type: "promotion", id: String(p._id), label: p.name }, ip: ctx.ip })
    ok(res, p)
  })
}
promotionsRouter.delete("/:id", requirePermission("promotions:write"), async (req, res) => {
  const ctx = ctxOf(req)
  const p = await Promotion.findOne({ _id: String(req.params.id), orgId: ctx.orgId })
  if (!p) throw notFound("Promotion")
  if (p.usedCount > 0) { p.status = "expired"; p.endsAt = new Date(); await p.save() } else await p.deleteOne()
  ok(res, { id: String(p._id) })
})
