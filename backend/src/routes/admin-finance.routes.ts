import { zHttpUrl } from "../lib/ssrf.js"
import { Router, type Request } from "express"
import mongoose, { Schema } from "mongoose"
import { z } from "zod"
import { crud } from "../lib/crud.js"
import { AppError, invalidState, notFound } from "../lib/errors.js"
import { created, ok } from "../lib/http.js"
import { toMajor } from "../lib/money.js"
import { oid } from "../lib/mongo.js"
import { paginate } from "../lib/query.js"
import { zDate, zId, zMoney, zText } from "../lib/validators.js"
import { requirePermission, requireStepUp } from "../middleware/auth.js"
import { actorOf, ctxOf } from "../middleware/context.js"
import { parse, validateBody } from "../middleware/validate.js"
import { appendAudit } from "../modules/audit/audit.model.js"
import { Announcement, Placement, Plan, Subscription, SupportTicket } from "../modules/commerce/models.js"
import { nextNumber } from "../modules/common/counter.model.js"
import { settlementPdf } from "../modules/documents/pdf.js"
import { commissionFor, computeCommission, pickRule, sellerBalance, sellerBalances } from "../modules/finance/commission.service.js"
import { Adjustment, CommissionRule, Invoice, LedgerEntry, Payment, Refund, Settlement } from "../modules/finance/finance.models.js"
import { enrichFinance } from "../modules/finance/finance.dto.js"
import { completeRefund, reverify } from "../modules/finance/payments.service.js"
import { approveSettlement, createAdjustment, decideAdjustment, generateSettlements, holdSettlement, recordTransfer } from "../modules/finance/settlement.service.js"
import { Organization } from "../modules/identity/models.js"
import { Warehouse } from "../modules/inventory/inventory.models.js"
import { NotificationTemplate } from "../modules/notifications/notification.model.js"
import { notifyOrg } from "../modules/notifications/notify.js"
import { DeliveryPartner, Shipment } from "../modules/orders/shipment.model.js"
import { shipmentDTO } from "../modules/orders/shipment.service.js"
import { Promotion } from "../modules/pricing/pricing.models.js"

export const adminFinanceRouter = Router()
const r = adminFinanceRouter
const P = (x: unknown) => String(x)
const reasonBody = validateBody(z.object({ reason: z.string().trim().min(3).max(2000) }))

/* ------------------------------- Transactions & refunds ------------------------------- */
r.get("/finance/transactions", requirePermission("finance:read"), async (req, res) => { const { items, meta } = await paginate(Payment, req.query as Record<string, unknown>, { search: ["reference", "gatewayRef"], filters: { status: { path: "status" }, gateway: { path: "gateway" }, type: { path: "type" }, reconciled: { path: "reconciled", type: "bool" } }, sort: { createdAt: "createdAt", amount: "amount" }, dateField: "createdAt" }); ok(res, await enrichFinance(items), meta) })
r.post("/finance/transactions/:id/reverify", requirePermission("finance:manage"), async (req, res) => ok(res, { status: await reverify(P(req.params.id)) }))
r.get("/finance/invoices", requirePermission("finance:read"), async (req, res) => { const { items, meta } = await paginate(Invoice, req.query as Record<string, unknown>, { search: ["number", "orderNumber"], filters: { status: { path: "status" }, sellerId: { path: "sellerOrgId", type: "id" }, buyerId: { path: "buyerOrgId", type: "id" } }, dateField: "issuedAt" }); ok(res, await enrichFinance(items), meta) })
r.get("/finance/refunds", requirePermission("finance:read"), async (req, res) => { const { items, meta } = await paginate(Refund, req.query as Record<string, unknown>, { search: ["reference", "reason"], filters: { status: { path: "status" }, source: { path: "source" } }, dateField: "createdAt" }); ok(res, await enrichFinance(items), meta) })
r.post("/finance/refunds/:id/approve", requirePermission("finance:manage"), validateBody(z.object({ gatewayRef: z.string().trim().min(2).max(120).optional(), comment: zText(500).optional() })), async (req, res) => {
  const ctx = ctxOf(req)
  const rf = await Refund.findById(P(req.params.id))
  if (!rf) throw notFound("Refund")
  if (rf.status === "requested") { rf.status = "approved"; rf.approvedBy = { id: ctx.userId, name: ctx.name }; await rf.save(); await appendAudit({ actor: actorOf(ctx), action: "refund.approved", entity: { type: "refund", id: String(rf._id), label: rf.reference }, reason: req.body.comment }) }
  if (req.body.gatewayRef) return ok(res, await completeRefund({ ...actorOf(ctx), type: "admin" } as never, String(rf._id), { gatewayRef: req.body.gatewayRef }))
  ok(res, rf)
})
r.post("/finance/refunds/:id/reject", requirePermission("finance:manage"), reasonBody, async (req, res) => { const rf = await Refund.findOneAndUpdate({ _id: P(req.params.id), status: { $in: ["requested", "approved"] } }, { status: "rejected", reason: req.body.reason }, { new: true }); if (!rf) throw invalidState("Refund cannot be rejected"); await appendAudit({ actor: actorOf(ctxOf(req)), action: "refund.rejected", entity: { type: "refund", id: String(rf._id), label: rf.reference }, reason: req.body.reason }); ok(res, rf) })
r.post("/finance/refunds/:id/retry", requirePermission("finance:manage"), async (req, res) => { const rf = await Refund.findOneAndUpdate({ _id: P(req.params.id), status: "failed" }, { status: "approved" }, { new: true }); if (!rf) throw invalidState("Only failed refunds can be retried"); ok(res, rf) })

/* ------------------------------- Settlements (maker-checker) ------------------------------- */
const stlDTO = async (s: InstanceType<typeof Settlement>) => { const o = await Organization.findById(s.sellerOrgId).select("legalName payoutAccount.verified payoutAccount.bankName payoutAccount.accountNumberMasked").lean(); return { ...(s.toJSON() as object), seller: { id: String(s.sellerOrgId), name: o?.legalName, payoutVerified: !!o?.payoutAccount?.verified, bank: o?.payoutAccount?.bankName, account: o?.payoutAccount?.accountNumberMasked } } }
/** Batched seller lookup for a page of settlements. */
async function stlDTOs(list: InstanceType<typeof Settlement>[]) {
  const os = await Organization.find({ _id: { $in: list.map((s) => s.sellerOrgId) } }).select("legalName payoutAccount.verified payoutAccount.bankName payoutAccount.accountNumberMasked").lean()
  const by = new Map(os.map((o) => [String(o._id), o]))
  return list.map((s) => { const o = by.get(String(s.sellerOrgId)); return { ...(s.toJSON() as object), seller: { id: String(s.sellerOrgId), name: o?.legalName, payoutVerified: !!o?.payoutAccount?.verified, bank: o?.payoutAccount?.bankName, account: o?.payoutAccount?.accountNumberMasked } } })
}
r.get("/finance/settlements", requirePermission("finance:read"), async (req, res) => { const { items, meta } = await paginate(Settlement, req.query as Record<string, unknown>, { search: ["number"], filters: { status: { path: "status" }, sellerId: { path: "sellerOrgId", type: "id" } }, sort: { createdAt: "createdAt", netPayout: "netPayout" }, dateField: "createdAt" }); ok(res, await stlDTOs(items), meta) })
r.get("/finance/settlements/:id", requirePermission("finance:read"), async (req, res) => { const s = await Settlement.findById(P(req.params.id)); if (!s) throw notFound("Settlement"); ok(res, { ...(await stlDTO(s)), entries: await LedgerEntry.find({ settlementId: s._id }).sort({ createdAt: 1 }).limit(2000) }) })
r.get("/finance/settlements/:id/statement", requirePermission("finance:read"), async (req, res) => { const s = await Settlement.findById(P(req.params.id)); if (!s) throw notFound("Settlement"); await settlementPdf(res, s) })
r.post("/finance/settlements/generate", requirePermission("finance:manage"), validateBody(z.object({ periodEnd: zDate.optional() })), async (req, res) => { const ctx = ctxOf(req); const ids = await generateSettlements(req.body.periodEnd ?? new Date(), { id: ctx.userId, name: ctx.name }); ok(res, { created: ids.length, ids }) })
r.post("/finance/settlements/:id/submit", requirePermission("finance:manage"), async (req, res) => { const s = await Settlement.findOneAndUpdate({ _id: P(req.params.id), status: "draft" }, { status: "pending_approval" }, { new: true }); if (!s) throw invalidState("Only drafts can be submitted"); ok(res, await stlDTO(s)) })
r.post("/finance/settlements/:id/approve", requirePermission("settlements:approve"), requireStepUp, validateBody(z.object({ comment: zText(1000).optional() })), async (req, res) => ok(res, await stlDTO((await approveSettlement(ctxOf(req), P(req.params.id), "approve", req.body.comment))!)))
r.post("/finance/settlements/:id/reject", requirePermission("settlements:approve"), requireStepUp, validateBody(z.object({ comment: z.string().trim().min(3).max(1000) })), async (req, res) => ok(res, await stlDTO((await approveSettlement(ctxOf(req), P(req.params.id), "reject", req.body.comment))!)))
r.post("/finance/settlements/:id/hold", requirePermission("finance:manage"), reasonBody, async (req, res) => ok(res, await stlDTO(await holdSettlement(ctxOf(req), P(req.params.id), true, req.body.reason))))
r.post("/finance/settlements/:id/release", requirePermission("finance:manage"), reasonBody, async (req, res) => ok(res, await stlDTO(await holdSettlement(ctxOf(req), P(req.params.id), false, req.body.reason))))
r.post("/finance/settlements/:id/record-transfer", requirePermission("finance:manage"), requireStepUp, validateBody(z.object({ bank: z.string().trim().min(2).max(120), reference: z.string().trim().min(3).max(120), amount: zMoney, transferredAt: zDate, proofFileId: zId.optional() })), async (req, res) => ok(res, await stlDTO((await recordTransfer(ctxOf(req), P(req.params.id), req.body))!)))

/* ------------------------------- Balances & adjustments ------------------------------- */
r.get("/finance/balances", requirePermission("finance:read"), async (req, res) => {
  const { items, meta } = await paginate(Organization, req.query as Record<string, unknown>, { search: ["legalName"], filters: { status: { path: "status" } } }, { kind: "seller" })
  const { redis } = await import("../lib/redis.js")
  // One ledger aggregation and one Redis MGET for the whole page (not two round trips per seller).
  const [balances, holds] = await Promise.all([sellerBalances(items.map((o) => o._id)), items.length ? redis.mget(...items.map((o) => `payout:hold:${o._id}`)) : Promise.resolve([])])
  ok(res, items.map((o, i) => { const b = balances.get(String(o._id)) ?? { available: 0, pending: 0, lifetimeGross: 0, lifetimeCommission: 0 }; return { id: String(o._id), seller: { id: String(o._id), name: o.legalName }, available: toMajor(b.available), pending: toMajor(b.pending), lifetimeGross: toMajor(b.lifetimeGross), lifetimeCommission: toMajor(b.lifetimeCommission), onHold: !!holds[i], payoutVerified: !!o.payoutAccount?.verified } }), meta)
})
for (const [action, hold] of [["hold", true], ["release", false]] as const) {
  r.post(`/finance/balances/:id/${action}`, requirePermission("finance:manage"), reasonBody, async (req, res) => {
    const ctx = ctxOf(req)
    const { redis } = await import("../lib/redis.js")
    if (hold) await redis.set(`payout:hold:${P(req.params.id)}`, req.body.reason)
    else await redis.del(`payout:hold:${P(req.params.id)}`)
    if (hold) await Settlement.updateMany({ sellerOrgId: P(req.params.id), status: { $in: ["pending_approval", "approved"] } }, { status: "on_hold", holdReason: req.body.reason })
    await appendAudit({ actor: actorOf(ctx), action: `balance.${action}`, entity: { type: "organization", id: P(req.params.id) }, reason: req.body.reason, ip: ctx.ip })
    ok(res, { id: P(req.params.id), onHold: hold })
  })
}
r.post("/finance/balances/:id/verify-payout-account", requirePermission("finance:manage"), requireStepUp, validateBody(z.object({ method: z.string().max(60), reference: z.string().max(120) })), async (req, res) => {
  const ctx = ctxOf(req)
  const o = await Organization.findOneAndUpdate({ _id: P(req.params.id), kind: "seller", "payoutAccount.bankName": { $exists: true } }, { "payoutAccount.verified": true }, { new: true })
  if (!o) throw notFound("Payout account")
  await appendAudit({ actor: actorOf(ctx), action: "payout_account.verified", entity: { type: "organization", id: String(o._id), label: o.legalName }, changes: [{ field: "reference", from: null, to: req.body.reference }], stepUp: true, ip: ctx.ip })
  ok(res, { verified: true })
})
r.get("/finance/adjustments", requirePermission("finance:read"), async (req, res) => { const { items, meta } = await paginate(Adjustment, req.query as Record<string, unknown>, { search: ["number", "reason", "target.label"], filters: { status: { path: "status" }, direction: { path: "direction" } }, dateField: "createdAt" }); ok(res, items, meta) })
r.post("/finance/adjustments", requirePermission("finance:manage"), validateBody(z.object({ sellerOrgId: zId, amount: zMoney.refine((v) => v > 0, "Must be positive"), direction: z.enum(["credit", "debit"]), reason: z.string().trim().min(5).max(2000), target: z.object({ type: z.enum(["settlement", "payment", "invoice", "seller_balance"]), id: z.string().max(60).optional(), label: z.string().max(200).optional() }).optional() })), async (req, res) => created(res, await createAdjustment(ctxOf(req), req.body)))
r.post("/finance/adjustments/:id/approve", requirePermission("settlements:approve"), requireStepUp, validateBody(z.object({ comment: zText(1000).optional() })), async (req, res) => ok(res, await decideAdjustment(ctxOf(req), P(req.params.id), "approve", req.body.comment)))
r.post("/finance/adjustments/:id/reject", requirePermission("settlements:approve"), validateBody(z.object({ comment: z.string().trim().min(3).max(1000) })), async (req, res) => ok(res, await decideAdjustment(ctxOf(req), P(req.params.id), "reject", req.body.comment)))

/* ------------------------------- Reconciliation ------------------------------- */
const ReconRun = mongoose.models.ReconRun ?? mongoose.model("ReconRun", new Schema({ number: String, gateway: String, periodStart: Date, periodEnd: Date, status: { type: String, default: "completed" }, checked: Number, matched: Number, mismatched: Number, items: [{ paymentId: Schema.Types.ObjectId, reference: String, issue: String, expected: String, actual: String, resolved: { type: Boolean, default: false }, resolution: String }], startedBy: { id: String, name: String } }, { timestamps: true }))
r.get("/finance/reconciliation", requirePermission("finance:read"), async (req, res) => { const { items, meta } = await paginate(ReconRun, req.query as Record<string, unknown>, { filters: { gateway: { path: "gateway" } }, dateField: "createdAt" }); ok(res, items.map((x) => ({ ...(x.toJSON() as Record<string, unknown>), items: undefined })), meta) })
/** Re-verifies pending gateway payments and flags successes lacking gateway references or amounts that disagree with orders. */
r.post("/finance/reconciliation", requirePermission("finance:manage"), validateBody(z.object({ gateway: z.enum(["esewa", "khalti", "all"]).default("all"), from: zDate, to: zDate })), async (req, res) => {
  const ctx = ctxOf(req)
  const gw = req.body.gateway === "all" ? { $in: ["esewa", "khalti"] } : req.body.gateway
  const pays = await Payment.find({ gateway: gw, createdAt: { $gte: req.body.from, $lte: new Date(+req.body.to + 864e5 - 1) } }).limit(5000)
  const items: Record<string, unknown>[] = []
  let matched = 0
  for (const p of pays) {
    if (p.status === "pending" && +p.createdAt < Date.now() - 15 * 60_000) { const st = await reverify(p._id).catch(() => "error"); if (st !== "success") items.push({ paymentId: p._id, reference: p.reference, issue: "pending_at_gateway", expected: "success", actual: String(st) }); else matched++; continue }
    if (p.status === "success" && !p.gatewayRef) { items.push({ paymentId: p._id, reference: p.reference, issue: "missing_gateway_reference", expected: "reference", actual: "none" }); continue }
    if (p.status === "disputed") { items.push({ paymentId: p._id, reference: p.reference, issue: "amount_mismatch", expected: String(toMajor(p.amount)), actual: "see gateway" }); continue }
    if (p.status === "success") { await Payment.updateOne({ _id: p._id }, { reconciled: true }); matched++ }
  }
  const run = await ReconRun.create({ number: await nextNumber("REC"), gateway: req.body.gateway, periodStart: req.body.from, periodEnd: req.body.to, checked: pays.length, matched, mismatched: items.length, items, startedBy: { id: ctx.userId, name: ctx.name } })
  await appendAudit({ actor: actorOf(ctx), action: "reconciliation.run", entity: { type: "reconciliation", id: String(run._id), label: run.number }, changes: [{ field: "mismatched", from: null, to: items.length }] })
  created(res, run)
})
r.get("/finance/reconciliation/:id/items", requirePermission("finance:read"), async (req, res) => { const run = await ReconRun.findById(P(req.params.id)); if (!run) throw notFound("Reconciliation run"); ok(res, run.items) })
r.post("/finance/reconciliation/:id/items/:itemId/resolve", requirePermission("finance:manage"), validateBody(z.object({ resolution: z.string().trim().min(3).max(1000) })), async (req, res) => {
  const run = await ReconRun.findOneAndUpdate({ _id: P(req.params.id), "items._id": P(req.params.itemId) }, { $set: { "items.$.resolved": true, "items.$.resolution": req.body.resolution } }, { new: true })
  if (!run) throw notFound("Reconciliation item")
  await appendAudit({ actor: actorOf(ctxOf(req)), action: "reconciliation.item_resolved", entity: { type: "reconciliation", id: String(run._id), label: run.number }, reason: req.body.resolution })
  ok(res, run.items.id(P(req.params.itemId)))
})

/* ------------------------------- Commission rules (versioned) ------------------------------- */
const crSchema = z.object({ name: z.string().trim().min(2).max(120), scope: z.enum(["global", "category", "seller", "plan"]), scopeRefId: zId.optional(), type: z.enum(["percentage", "fixed"]), value: z.number().min(0).max(100000), minFee: zMoney.optional(), maxFee: zMoney.optional(), transactionFee: z.object({ percentage: z.number().min(0).max(100).optional(), fixed: zMoney.optional() }).optional(), priority: z.number().int().min(0).max(100).default(10), effectiveFrom: zDate, effectiveTo: zDate.optional(), reason: z.string().trim().min(3).max(1000) })
  .superRefine((v, c) => { if (v.scope !== "global" && !v.scopeRefId) c.addIssue({ code: "custom", path: ["scopeRefId"], message: "Select the scope target" }); if (v.type === "percentage" && v.value > 100) c.addIssue({ code: "custom", path: ["value"], message: "Max 100%" }); if (v.minFee != null && v.maxFee != null && v.minFee > v.maxFee) c.addIssue({ code: "custom", path: ["maxFee"], message: "Must be ≥ min fee" }) })
async function scopeName(scope: string, id?: string) {
  if (!id) return undefined
  if (scope === "seller") return (await Organization.findOne({ _id: id, kind: "seller" }).select("legalName").lean())?.legalName ?? Promise.reject(notFound("Seller"))
  if (scope === "category") { const { Category } = await import("../modules/catalog/catalog.models.js"); return (await Category.findById(id).select("name").lean())?.name ?? Promise.reject(notFound("Category")) }
  if (scope === "plan") return (await Plan.findById(id).select("name").lean())?.name ?? Promise.reject(notFound("Plan"))
}
r.get("/commissions/rules", requirePermission("finance:read"), async (req, res) => { const { items, meta } = await paginate(CommissionRule, req.query as Record<string, unknown>, { search: ["name", "scopeRefName"], filters: { scope: { path: "scope" }, ruleKey: { path: "ruleKey" } }, sort: { effectiveFrom: "effectiveFrom", priority: "priority" } }, { supersededAt: null }); ok(res, items.map((x) => x.toJSON({ virtuals: true })), meta) })
r.get("/commissions/rules/:id", requirePermission("finance:read"), async (req, res) => { const x = await CommissionRule.findById(P(req.params.id)); if (!x) throw notFound("Commission rule"); ok(res, x.toJSON({ virtuals: true })) })
r.get("/commissions/rules/:id/versions", requirePermission("finance:read"), async (req, res) => { const x = await CommissionRule.findById(P(req.params.id)); if (!x) throw notFound("Commission rule"); ok(res, (await CommissionRule.find({ ruleKey: x.ruleKey }).sort({ version: -1 })).map((v) => v.toJSON({ virtuals: true }))) })
r.post("/commissions/rules", requirePermission("commissions:manage"), requireStepUp, validateBody(crSchema), async (req, res) => {
  const ctx = ctxOf(req)
  const x = await CommissionRule.create({ ...req.body, ruleKey: `cr_${Date.now().toString(36)}`, scopeRefName: await scopeName(req.body.scope, req.body.scopeRefId), version: 1, createdBy: { id: ctx.userId, name: ctx.name } })
  await appendAudit({ actor: actorOf(ctx), action: "commission_rule.created", entity: { type: "commission_rule", id: String(x._id), label: x.name }, reason: req.body.reason, stepUp: true, ip: ctx.ip })
  created(res, x.toJSON({ virtuals: true }))
})
/** New version supersedes the old at effectiveFrom; historical ledger entries keep the rule snapshot they were computed with. */
r.post("/commissions/rules/:id/versions", requirePermission("commissions:manage"), requireStepUp, validateBody(crSchema), async (req, res) => {
  const ctx = ctxOf(req)
  const old = await CommissionRule.findOne({ _id: P(req.params.id), supersededAt: null })
  if (!old) throw notFound("Current commission rule")
  const at = req.body.effectiveFrom > new Date() ? req.body.effectiveFrom : new Date()
  old.supersededAt = at
  await old.save()
  const x = await CommissionRule.create({ ...req.body, effectiveFrom: at, ruleKey: old.ruleKey, version: old.version + 1, scopeRefName: await scopeName(req.body.scope, req.body.scopeRefId), createdBy: { id: ctx.userId, name: ctx.name } })
  await appendAudit({ actor: actorOf(ctx), action: "commission_rule.versioned", entity: { type: "commission_rule", id: String(x._id), label: `${x.name} v${x.version}` }, reason: req.body.reason, changes: [{ field: "value", from: old.value, to: x.value }, { field: "type", from: old.type, to: x.type }], stepUp: true, ip: ctx.ip })
  created(res, x.toJSON({ virtuals: true }))
})
r.post("/commissions/rules/:id/deactivate", requirePermission("commissions:manage"), requireStepUp, reasonBody, async (req, res) => { const x = await CommissionRule.findByIdAndUpdate(P(req.params.id), { inactive: true, reason: req.body.reason }, { new: true }); if (!x) throw notFound("Commission rule"); await appendAudit({ actor: actorOf(ctxOf(req)), action: "commission_rule.deactivated", entity: { type: "commission_rule", id: String(x._id), label: x.name }, reason: req.body.reason, stepUp: true }); ok(res, x.toJSON({ virtuals: true })) })
r.post("/commissions/preview", requirePermission("finance:read"), validateBody(z.object({ sellerId: zId, categoryId: zId.optional(), amount: zMoney, at: zDate.optional(), draftRule: crSchema.innerType().partial().optional() })), async (req, res) => {
  const seller = await Organization.findById(req.body.sellerId).select("planId").lean()
  const base = req.body.amount
  if (req.body.draftRule?.type && req.body.draftRule.value != null) {
    const draft = new CommissionRule({ ...req.body.draftRule, name: req.body.draftRule.name ?? "Draft", scope: req.body.draftRule.scope ?? "global", ruleKey: "draft", effectiveFrom: new Date(0) })
    const current = await commissionFor({ sellerId: req.body.sellerId, categoryId: req.body.categoryId, planId: seller?.planId ? String(seller.planId) : undefined, base, at: req.body.at })
    const rules = await CommissionRule.find({ inactive: false })
    const withDraft = computeCommission(pickRule([...rules, draft], { sellerId: req.body.sellerId, categoryId: req.body.categoryId, planId: seller?.planId ? String(seller.planId) : undefined, at: req.body.at ?? new Date() }), base)
    return ok(res, { current: { ...current, commission: toMajor(current.commission), transactionFee: toMajor(current.transactionFee) }, withDraft: { ...withDraft, commission: toMajor(withDraft.commission), transactionFee: toMajor(withDraft.transactionFee) } })
  }
  const c = await commissionFor({ sellerId: req.body.sellerId, categoryId: req.body.categoryId, planId: seller?.planId ? String(seller.planId) : undefined, base, at: req.body.at })
  ok(res, { ...c, commission: toMajor(c.commission), transactionFee: toMajor(c.transactionFee), sellerReceives: toMajor(base - c.commission - c.transactionFee) })
})
r.get("/commissions/ledger", requirePermission("finance:read"), async (req, res) => { const { items, meta } = await paginate(LedgerEntry, req.query as Record<string, unknown>, { search: ["refId", "memo"], filters: { type: { path: "type" }, sellerId: { path: "sellerOrgId", type: "id" }, settlementId: { path: "settlementId", type: "id" } }, dateField: "createdAt" }); ok(res, items, meta) })

/* ------------------------------- Subscriptions ------------------------------- */
r.use("/subscriptions/plans", crud({ model: Plan, entity: "Plan", read: "finance:read", write: "subscriptions:manage", scope: () => ({}), remove: "soft", list: { search: ["name", "code"], filters: { status: { path: "status" } } }, create: z.object({ name: z.string().trim().min(2).max(80), code: z.string().trim().regex(/^[a-z0-9_-]{2,30}$/), price: zMoney, interval: z.enum(["monthly", "yearly"]), features: z.array(z.string().max(200)).max(30).default([]), limits: z.object({ products: z.number().int().min(0), users: z.number().int().min(0), warehouses: z.number().int().min(0) }).partial().optional(), commissionDiscountPct: z.number().min(0).max(100).optional() }), update: z.object({ name: z.string().trim().min(2).max(80).optional(), features: z.array(z.string().max(200)).max(30).optional(), limits: z.object({ products: z.number().int().min(0), users: z.number().int().min(0), warehouses: z.number().int().min(0) }).partial().optional(), status: z.enum(["active", "inactive"]).optional() }) }))
r.get("/subscriptions/invoices", requirePermission("finance:read"), async (req, res) => { const { items, meta } = await paginate(LedgerEntry, req.query as Record<string, unknown>, { search: ["refId"], filters: { sellerId: { path: "sellerOrgId", type: "id" } }, dateField: "createdAt" }, { type: "subscription_fee" }); ok(res, items.map((e) => ({ id: String(e._id), number: e.refId, sellerOrgId: String(e.sellerOrgId), amount: toMajor(-e.amount), status: e.settlementId ? "paid" : "due", createdAt: e.createdAt })), meta) })
r.get("/subscriptions/invoices/:id/pdf", requirePermission("finance:read"), async (req, res) => { const e = await LedgerEntry.findOne({ _id: P(req.params.id), type: "subscription_fee" }); if (!e) throw notFound("Subscription invoice"); const inv = new Invoice({ number: e.refId ?? String(e._id), sellerOrgId: oid("000000000000000000000000"), buyerOrgId: e.sellerOrgId, sellerOrderId: e._id, lines: [{ description: e.memo ?? "Subscription", quantity: 1, unitPrice: -e.amount, total: -e.amount, tax: 0, taxRate: 0 }], subtotal: -e.amount, total: -e.amount, dueAt: e.createdAt }); const { invoicePdf } = await import("../modules/documents/pdf.js"); await invoicePdf(res, inv) })
r.get("/subscriptions", requirePermission("finance:read"), async (req, res) => { const { items, meta } = await paginate(Subscription, req.query as Record<string, unknown>, { search: ["orgName", "planName"], filters: { status: { path: "status" }, planId: { path: "planId", type: "id" } } }); ok(res, items, meta) })
r.post("/subscriptions", requirePermission("subscriptions:manage"), validateBody(z.object({ orgId: zId, planId: zId, startsAt: zDate.optional() })), async (req, res) => {
  const [o, plan] = await Promise.all([Organization.findOne({ _id: req.body.orgId, kind: "seller" }), Plan.findOne({ _id: req.body.planId, status: "active" })])
  if (!o) throw notFound("Seller")
  if (!plan) throw notFound("Plan")
  if (await Subscription.exists({ orgId: o._id, status: { $in: ["active", "trialing", "past_due"] } })) throw new AppError("CONFLICT", "Seller already has an active subscription; change plan instead")
  const start = req.body.startsAt ?? new Date()
  const end = new Date(start); end.setMonth(end.getMonth() + (plan.interval === "yearly" ? 12 : 1))
  const s = await Subscription.create({ orgId: o._id, orgName: o.legalName, planId: plan._id, planName: plan.name, status: "active", currentPeriodStart: start, currentPeriodEnd: end })
  o.planId = plan._id
  await o.save()
  if (plan.price > 0) await LedgerEntry.create({ sellerOrgId: o._id, type: "subscription_fee", amount: -plan.price, refId: await nextNumber("SUB"), memo: `${plan.name} subscription`, availableAt: new Date() })
  await appendAudit({ actor: actorOf(ctxOf(req)), action: "subscription.created", entity: { type: "subscription", id: String(s._id), label: `${o.legalName} / ${plan.name}` } })
  created(res, s)
})
r.post("/subscriptions/:id/:action", requirePermission("subscriptions:manage"), validateBody(z.object({ planId: zId.optional(), reason: zText(1000).optional(), immediate: z.boolean().optional() })), async (req, res) => {
  const action = parse(z.enum(["cancel", "change-plan", "renew"]), req.params.action)
  const ctx = ctxOf(req)
  const s = await Subscription.findById(P(req.params.id))
  if (!s) throw notFound("Subscription")
  if (action === "cancel") { if (req.body.immediate) s.status = "cancelled"; else s.cancelAtPeriodEnd = true }
  if (action === "change-plan") { const plan = await Plan.findOne({ _id: req.body.planId, status: "active" }); if (!plan) throw notFound("Plan"); s.planId = plan._id; s.planName = plan.name; await Organization.updateOne({ _id: s.orgId }, { planId: plan._id }) }
  if (action === "renew") { const plan = await Plan.findById(s.planId); if (!plan) throw notFound("Plan"); const start = s.currentPeriodEnd && s.currentPeriodEnd > new Date() ? s.currentPeriodEnd : new Date(); const end = new Date(start); end.setMonth(end.getMonth() + (plan.interval === "yearly" ? 12 : 1)); s.currentPeriodStart = start; s.currentPeriodEnd = end; s.status = "active"; s.cancelAtPeriodEnd = false; if (plan.price > 0) await LedgerEntry.create({ sellerOrgId: s.orgId, type: "subscription_fee", amount: -plan.price, refId: await nextNumber("SUB"), memo: `${plan.name} renewal`, availableAt: new Date() }) }
  await s.save()
  await appendAudit({ actor: actorOf(ctx), action: `subscription.${action}`, entity: { type: "subscription", id: String(s._id), label: s.orgName ?? "" }, reason: req.body.reason, ip: ctx.ip })
  ok(res, s)
})

/* ------------------------------- Promotions & marketing ------------------------------- */
/* Home-page slider banners: the admin form's fields (title, image, link, audience, position, schedule). */
const bannerLink = z.string().trim().max(500).refine((u) => (u.startsWith("/") && !u.startsWith("//")) || u.startsWith("https://"), "Use a site path (/search?…) or an https URL")
const bannerInput = z.object({
  title: z.string().trim().min(2).max(120), subtitle: z.string().trim().max(200).optional(), ctaLabel: z.string().trim().max(30).optional(),
  imageId: zId, linkUrl: bannerLink.optional().or(z.literal("")), audience: z.enum(["all", "guests", "buyers", "sellers"]).default("all"),
  buyerTypes: z.array(z.string().max(40)).max(20).default([]), position: z.number().int().min(1).max(100).default(1), startsAt: zDate, endsAt: zDate,
})
async function bannerDTOs(list: InstanceType<typeof Placement>[]) {
  const { fileRefs } = await import("../modules/files/files.service.js")
  const files = await fileRefs(list.map((b) => b.imageFileId))
  const now = new Date()
  return list.map((b) => ({
    id: String(b._id), title: b.name, subtitle: b.subtitle, ctaLabel: b.ctaLabel, image: b.imageFileId ? files.get(String(b.imageFileId)) : undefined, linkUrl: b.link,
    audience: b.audience, buyerTypes: b.buyerTypes, position: b.priority, startsAt: b.startsAt, endsAt: b.endsAt, impressions: b.impressions, clicks: b.clicks,
    status: b.status === "ended" || (b.endsAt && b.endsAt < now) ? "ended" : b.status === "paused" ? "draft" : b.startsAt && b.startsAt > now ? "scheduled" : "active",
  }))
}
async function assertBannerImage(ctx: Parameters<typeof actorOf>[0], imageId: string) {
  const { assertOwnFiles } = await import("../modules/files/files.service.js")
  await assertOwnFiles(ctx, [imageId], ["banner", "product_image", "logo"]) // public image uploaded by this admin
}
r.get("/promotions/banners", requirePermission("promotions:manage"), async (req, res) => {
  const { items, meta } = await paginate(Placement, req.query as Record<string, unknown>, { search: ["name"], sort: { position: "priority", startsAt: "startsAt" }, defaultSort: "position" }, { kind: "banner" })
  ok(res, await bannerDTOs(items), meta)
})
r.post("/promotions/banners", requirePermission("promotions:manage"), validateBody(bannerInput), async (req, res) => {
  const ctx = ctxOf(req)
  const b = req.body as z.infer<typeof bannerInput>
  if (b.endsAt <= b.startsAt) throw new AppError("VALIDATION_ERROR", "End date must be after the start date", [{ field: "endsAt", message: "After start" }])
  await assertBannerImage(ctx, b.imageId)
  const x = await Placement.create({ kind: "banner", name: b.title, subtitle: b.subtitle, ctaLabel: b.ctaLabel, imageFileId: b.imageId, link: b.linkUrl || undefined, audience: b.audience, buyerTypes: b.audience === "buyers" ? b.buyerTypes : [], priority: b.position, startsAt: b.startsAt, endsAt: new Date(+b.endsAt + 864e5 - 1), status: "active" })
  await appendAudit({ actor: actorOf(ctx), action: "banner.created", entity: { type: "banner", id: String(x._id), label: x.name }, ip: ctx.ip })
  created(res, (await bannerDTOs([x]))[0])
})
r.patch("/promotions/banners/:id", requirePermission("promotions:manage"), validateBody(bannerInput.partial().extend({ status: z.enum(["active", "paused"]).optional() })), async (req, res) => {
  const ctx = ctxOf(req)
  const b = req.body as Partial<z.infer<typeof bannerInput>> & { status?: "active" | "paused" }
  const x = await Placement.findOne({ _id: P(req.params.id), kind: "banner" })
  if (!x) throw notFound("Banner")
  if (b.imageId) { await assertBannerImage(ctx, b.imageId); x.imageFileId = b.imageId as never }
  x.set({ ...(b.title ? { name: b.title } : {}), ...(b.subtitle !== undefined ? { subtitle: b.subtitle } : {}), ...(b.ctaLabel !== undefined ? { ctaLabel: b.ctaLabel } : {}), ...(b.linkUrl !== undefined ? { link: b.linkUrl || undefined } : {}), ...(b.audience ? { audience: b.audience, buyerTypes: b.audience === "buyers" ? b.buyerTypes ?? x.buyerTypes : [] } : {}), ...(b.position ? { priority: b.position } : {}), ...(b.startsAt ? { startsAt: b.startsAt } : {}), ...(b.endsAt ? { endsAt: new Date(+b.endsAt + 864e5 - 1) } : {}), ...(b.status ? { status: b.status } : {}) })
  if (x.endsAt && x.startsAt && x.endsAt <= x.startsAt) throw new AppError("VALIDATION_ERROR", "End date must be after the start date")
  await x.save()
  await appendAudit({ actor: actorOf(ctx), action: "banner.updated", entity: { type: "banner", id: String(x._id), label: x.name }, ip: ctx.ip })
  ok(res, (await bannerDTOs([x]))[0])
})
r.delete("/promotions/banners/:id", requirePermission("promotions:manage"), async (req, res) => {
  const x = await Placement.findOneAndDelete({ _id: P(req.params.id), kind: "banner" })
  if (!x) throw notFound("Banner")
  await appendAudit({ actor: actorOf(ctxOf(req)), action: "banner.deleted", entity: { type: "banner", id: String(x._id), label: x.name } })
  ok(res, { id: String(x._id) })
})

for (const kind of ["banners", "placements", "coupons"] as const) {
  const k = kind === "banners" ? "banner" : kind === "placements" ? "placement" : "coupon"
  if (kind !== "banners") r.use(`/promotions/${kind}`, crud({
    model: Placement, entity: k, read: "promotions:manage", write: "promotions:manage", scope: () => ({ kind: k }), stamp: () => ({ kind: k }), remove: true,
    list: { search: ["name", "code", "slot"], filters: { status: { path: "status" }, slot: { path: "slot" } }, sort: { priority: "priority", startsAt: "startsAt" } },
    create: z.object({ name: z.string().trim().min(2).max(120), slot: z.string().max(60).optional(), imageFileId: zId.optional(), link: z.string().max(500).refine((u) => u.startsWith("/") || u.startsWith("https://"), "Use a relative path or https URL").optional(), sellerOrgId: zId.optional(), productIds: z.array(zId).max(50).default([]), code: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{3,30}$/).optional(), discountType: z.enum(["percentage", "fixed"]).optional(), value: z.number().min(0).optional(), maxDiscount: zMoney.optional(), minOrderValue: zMoney.optional(), usageLimit: z.number().int().min(1).optional(), startsAt: zDate, endsAt: zDate, priority: z.number().int().min(0).max(100).default(0), status: z.enum(["draft", "active", "paused"]).default("draft") }).refine((v) => v.endsAt > v.startsAt, { path: ["endsAt"], message: "End must be after start" }).refine((v) => k !== "coupon" || (!!v.code && !!v.discountType && v.value != null), { path: ["code"], message: "Coupons need a code, type and value" }),
    update: z.object({ name: z.string().trim().min(2).max(120).optional(), slot: z.string().max(60).optional(), imageFileId: zId.optional(), link: z.string().max(500).optional(), productIds: z.array(zId).max(50).optional(), startsAt: zDate.optional(), endsAt: zDate.optional(), priority: z.number().int().min(0).max(100).optional(), status: z.enum(["draft", "active", "paused", "ended"]).optional() }),
    beforeCreate: async (_ctx, d) => { if (d.code && (await Placement.exists({ kind: "coupon", code: d.code, status: { $in: ["active", "draft", "paused"] } }))) throw new AppError("CONFLICT", "Coupon code already exists"); if (d.discountType === "percentage" && d.value > 100) throw new AppError("VALIDATION_ERROR", "Max 100%"); return d },
  }))
  r.post(`/promotions/${kind}/:id/${kind === "coupons" ? "disable" : "end"}`, requirePermission("promotions:manage"), async (req, res) => { const x = await Placement.findOneAndUpdate({ _id: P(req.params.id), kind: k }, { status: "ended", endsAt: new Date() }, { new: true }); if (!x) throw notFound(k); await appendAudit({ actor: actorOf(ctxOf(req)), action: `${k}.ended`, entity: { type: k, id: String(x._id), label: x.name } }); ok(res, kind === "banners" ? (await bannerDTOs([x]))[0] : x) })
}
r.get("/promotions/seller", requirePermission("promotions:manage"), async (req, res) => { const { items, meta } = await paginate(Promotion, req.query as Record<string, unknown>, { search: ["name", "code"], filters: { status: { path: "status" }, sellerId: { path: "orgId", type: "id" }, type: { path: "type" } }, dateField: "startsAt" }); ok(res, items, meta) })
r.post("/promotions/seller/:id/:action", requirePermission("promotions:manage"), validateBody(z.object({ reason: zText(1000).optional() })), async (req, res) => {
  const action = parse(z.enum(["approve", "reject", "pause"]), req.params.action)
  const p = await Promotion.findById(P(req.params.id))
  if (!p) throw notFound("Promotion")
  if (action === "reject" && !req.body.reason) throw new AppError("VALIDATION_ERROR", "Give a reason")
  p.status = action === "approve" ? (p.startsAt > new Date() ? "scheduled" : "active") : action === "reject" ? "rejected" : "paused"
  p.rejectionReason = action === "reject" ? req.body.reason : p.rejectionReason
  await p.save()
  await appendAudit({ actor: actorOf(ctxOf(req)), action: `promotion.admin_${action}`, entity: { type: "promotion", id: String(p._id), label: p.name }, reason: req.body.reason })
  await notifyOrg(String(p.orgId), { event: "product.reviewed", title: `Promotion ${p.status}: ${p.name}`, body: req.body.reason ?? "" }, "promotions:read").catch(() => undefined)
  ok(res, p)
})

/* ------------------------------- Logistics ------------------------------- */
r.use("/logistics/partners", crud({ model: DeliveryPartner, entity: "Delivery partner", read: "logistics:read", write: "logistics:manage", scope: () => ({}), stamp: () => ({ orgId: null }), remove: "soft", list: { search: ["name", "phone"], filters: { status: { path: "status" }, coldChainCapable: { path: "coldChainCapable", type: "bool" } } }, create: z.object({ name: z.string().trim().min(2).max(120), contactName: z.string().max(120).optional(), phone: z.string().max(30), email: z.string().email().optional(), coldChainCapable: z.boolean().default(false), trackingUrlTemplate: zHttpUrl.optional(), regions: z.array(z.string().max(60)).max(20).default([]) }), update: z.object({ name: z.string().trim().min(2).max(120).optional(), phone: z.string().max(30).optional(), coldChainCapable: z.boolean().optional(), status: z.enum(["active", "inactive", "suspended"]).optional() }) }))
r.get("/logistics/shipments", requirePermission("logistics:read"), async (req, res) => { const { items, meta } = await paginate(Shipment, req.query as Record<string, unknown>, { search: ["number", "trackingNumber", "order.number", "buyer.name"], filters: { status: { path: "status" }, coldChain: { path: "coldChain", type: "bool" }, excursion: { path: "excursion", type: "bool" }, sellerId: { path: "sellerOrgId", type: "id" } }, dateField: "createdAt" }); ok(res, await Promise.all(items.map(shipmentDTO)), meta) })
r.get("/logistics/excursions", requirePermission("logistics:read"), async (req, res) => { const { items, meta } = await paginate(Shipment, req.query as Record<string, unknown>, { search: ["number", "order.number"], dateField: "createdAt" }, { excursion: true }); ok(res, await Promise.all(items.map(async (s) => ({ ...(await shipmentDTO(s)), excursionStatus: ([...s.events].reverse().find((e: { status?: string | null }) => e.status?.startsWith("excursion_"))?.status ?? "excursion_open").replace("excursion_", "") }))), meta) })
r.post("/logistics/excursions/:id/:action", requirePermission("logistics:manage"), validateBody(z.object({ note: z.string().trim().min(3).max(2000) })), async (req, res) => {
  const action = parse(z.enum(["investigate", "quarantine", "close"]), req.params.action)
  const ctx = ctxOf(req)
  const s = await Shipment.findOne({ _id: P(req.params.id), excursion: true })
  if (!s) throw notFound("Excursion")
  s.events.push({ status: `excursion_${action === "investigate" ? "investigating" : action === "quarantine" ? "quarantined" : "closed"}`, note: req.body.note, createdAt: new Date() })
  await s.save()
  if (action === "quarantine") {
    // Goods already at the buyer: flag buyer stock from these batches so it is not dispensed.
    const { BuyerStockItem } = await import("../modules/commerce/models.js")
    await BuyerStockItem.updateMany({ orgId: s.buyerOrgId, $or: s.items.map((i) => ({ productId: i.productId, batchNumber: i.batchNumber })) }, { status: "quarantined" })
    for (const org of [s.buyerOrgId, s.sellerOrgId]) await notifyOrg(String(org), { event: "compliance.notice", title: `Cold-chain excursion: quarantine ${s.number}`, body: req.body.note, critical: true }).catch(() => undefined)
  }
  await appendAudit({ actor: actorOf(ctx), action: `excursion.${action}`, entity: { type: "shipment", id: String(s._id), label: s.number }, reason: req.body.note, ip: ctx.ip })
  ok(res, await shipmentDTO(s))
})
r.get("/logistics/warehouses", requirePermission("logistics:read"), async (req, res) => { const { items, meta } = await paginate(Warehouse, req.query as Record<string, unknown>, { search: ["name", "code"], filters: { status: { path: "status" }, coldChain: { path: "coldChain", type: "bool" }, sellerId: { path: "orgId", type: "id" } } }); const orgs = await Organization.find({ _id: { $in: items.map((w) => w.orgId) } }).select("legalName").lean(); const by = new Map(orgs.map((o) => [String(o._id), o.legalName])); ok(res, items.map((w) => ({ ...(w.toJSON() as object), seller: { id: String(w.orgId), name: by.get(String(w.orgId)) } })), meta) })
r.post("/logistics/warehouses/:id/:action", requirePermission("logistics:manage"), validateBody(z.object({ reason: zText(1000).optional(), inspectedAt: zDate.optional() })), async (req, res) => {
  const action = parse(z.enum(["suspend", "verify-cold-chain", "reactivate"]), req.params.action)
  const w = await Warehouse.findById(P(req.params.id))
  if (!w) throw notFound("Warehouse")
  if (action === "suspend") w.status = "suspended"
  if (action === "reactivate") w.status = "active"
  if (action === "verify-cold-chain") { if (!w.coldChain) throw invalidState("Warehouse is not declared cold-chain"); w.coldChainVerified = true; w.lastInspectionAt = req.body.inspectedAt ?? new Date() }
  await w.save()
  await appendAudit({ actor: actorOf(ctxOf(req)), action: `warehouse.${action}`, entity: { type: "warehouse", id: String(w._id), label: w.name }, reason: req.body.reason })
  ok(res, w)
})
r.get("/logistics/performance", requirePermission("logistics:read"), async (req, res) => {
  const since = new Date(Date.now() - 90 * 864e5)
  const rows = await Shipment.aggregate([{ $match: { createdAt: { $gte: since } } }, { $group: { _id: "$deliveryPartner.id", name: { $first: "$deliveryPartner.name" }, shipments: { $sum: 1 }, delivered: { $sum: { $cond: [{ $eq: ["$status", "delivered"] }, 1, 0] } }, failed: { $sum: { $cond: [{ $eq: ["$status", "failed"] }, 1, 0] } }, excursions: { $sum: { $cond: ["$excursion", 1, 0] } }, avgMs: { $avg: { $cond: [{ $ifNull: ["$deliveredAt", false] }, { $subtract: ["$deliveredAt", "$createdAt"] }, null] } } } }, { $sort: { shipments: -1 } }])
  ok(res, rows.map((x) => ({ partnerId: x._id ? String(x._id) : null, name: x.name ?? "Self-delivery", shipments: x.shipments, deliveryRate: x.shipments ? Math.round((x.delivered / x.shipments) * 1000) / 10 : 0, failed: x.failed, excursions: x.excursions, avgDeliveryDays: x.avgMs ? Math.round((x.avgMs / 864e5) * 10) / 10 : null })))
})

/* ------------------------------- Communications ------------------------------- */
r.use("/communications/templates", crud({ model: NotificationTemplate, entity: "Template", read: "communications:manage", write: "communications:manage", scope: () => ({}), list: { search: ["key", "name"], filters: { channel: { path: "channel" } } }, create: z.object({ key: z.string().regex(/^[a-z0-9_.]{3,60}$/), name: z.string().max(120), channel: z.enum(["email", "sms", "in_app"]), subject: z.string().max(200).optional(), body: z.string().min(1).max(20000), active: z.boolean().default(true) }).passthrough(), update: z.object({ name: z.string().max(120).optional(), subject: z.string().max(200).optional(), body: z.string().min(1).max(20000).optional(), active: z.boolean().optional() }).passthrough() }))
r.post("/communications/templates/:id/test", requirePermission("communications:manage"), validateBody(z.object({ to: z.string().max(200), vars: z.record(z.string()).default({}) })), async (req, res) => {
  const t = await NotificationTemplate.findById(P(req.params.id)).lean() as { channel?: string; subject?: string; body?: string } | null
  if (!t) throw notFound("Template")
  const render = (s: string) => s.replace(/{{\s*(\w+)\s*}}/g, (_, k: string) => String(req.body.vars[k] ?? `{{${k}}}`))
  const { enqueue } = await import("../jobs/queues.js")
  if (t.channel === "sms") await enqueue("sms", "send", { to: req.body.to, text: render(t.body ?? "") })
  else await enqueue("email", "send", { to: req.body.to, subject: `[TEST] ${render(t.subject ?? "")}`, text: render(t.body ?? "") })
  ok(res, { sent: true, preview: { subject: render(t.subject ?? ""), body: render(t.body ?? "") } })
})
r.use("/communications/announcements", crud({ model: Announcement, entity: "Announcement", read: "communications:manage", write: "communications:manage", scope: () => ({}), stamp: () => ({}), list: { search: ["title"], filters: { status: { path: "status" }, audience: { path: "audience" } }, dateField: "createdAt" }, create: z.object({ title: z.string().trim().min(3).max(200), body: z.string().trim().min(10).max(10000), audience: z.enum(["all", "sellers", "buyers"]), channels: z.array(z.enum(["in_app", "email"])).min(1), scheduledAt: zDate.optional() }), update: z.object({ title: z.string().trim().min(3).max(200).optional(), body: z.string().trim().min(10).max(10000).optional(), audience: z.enum(["all", "sellers", "buyers"]).optional(), scheduledAt: zDate.optional() }), beforeCreate: (ctx, d) => ({ ...d, status: d.scheduledAt ? "scheduled" : "draft", createdBy: { id: ctx.userId, name: ctx.name } }) }))
r.post("/communications/announcements/:id/send", requirePermission("communications:manage"), async (req, res) => {
  const a = await Announcement.findOneAndUpdate({ _id: P(req.params.id), status: { $in: ["draft", "scheduled"] } }, { status: "sent", sentAt: new Date() }, { new: true })
  if (!a) throw invalidState("Already sent")
  const orgs = await Organization.find({ status: { $in: ["verified", "pending", "expired"] }, ...(a.audience === "all" ? {} : { kind: a.audience === "sellers" ? "seller" : "buyer" }) }).select("_id").lean()
  for (const o of orgs) await notifyOrg(String(o._id), { event: "other", title: a.title, body: a.body.slice(0, 500) }).catch(() => undefined)
  await appendAudit({ actor: actorOf(ctxOf(req)), action: "announcement.sent", entity: { type: "announcement", id: String(a._id), label: a.title }, changes: [{ field: "recipients", from: null, to: orgs.length }] })
  ok(res, a)
})
r.post("/communications/announcements/:id/cancel", requirePermission("communications:manage"), async (req, res) => { const a = await Announcement.findOneAndUpdate({ _id: P(req.params.id), status: "scheduled" }, { status: "draft", scheduledAt: null }, { new: true }); if (!a) throw invalidState("Only scheduled announcements can be cancelled"); ok(res, a) })

/* ------------------------------- Support desk ------------------------------- */
const ticketDTO = async (t: InstanceType<typeof SupportTicket>) => ({ ...(t.toJSON() as object), messages: t.messages.map((m) => ({ id: String(m._id), author: m.author, side: m.side, message: m.message, internal: m.internal, createdAt: m.createdAt })) })
const loadTicket = async (req: Request) => { const t = await SupportTicket.findById(P(req.params.id)); if (!t) throw notFound("Ticket"); return t }
r.get("/support/tickets", requirePermission("support:read"), async (req, res) => { const { items, meta } = await paginate(SupportTicket, req.query as Record<string, unknown>, { search: ["number", "subject", "orgName"], filters: { status: { path: "status" }, priority: { path: "priority" }, portal: { path: "portal" }, category: { path: "category" }, assignee: { path: "assignedTo.id" } }, sort: { createdAt: "createdAt", slaDueAt: "slaDueAt", priority: "priority" }, dateField: "createdAt" }); ok(res, await Promise.all(items.map(ticketDTO)), meta) })
r.get("/support/tickets/:id", requirePermission("support:read"), async (req, res) => ok(res, await ticketDTO(await loadTicket(req))))
r.post("/support/tickets/:id/assign-to-me", requirePermission("support:manage"), async (req, res) => { const ctx = ctxOf(req); const t = await loadTicket(req); t.assignedTo = { id: ctx.userId, name: ctx.name }; if (t.status === "open") t.status = "in_progress"; await t.save(); ok(res, await ticketDTO(t)) })
r.post("/support/tickets/:id/messages", requirePermission("support:manage"), validateBody(z.object({ message: z.string().trim().min(1).max(5000), internal: z.boolean().default(false) })), async (req, res) => {
  const ctx = ctxOf(req)
  const t = await loadTicket(req)
  t.messages.push({ authorId: ctx.userId, author: `${ctx.name} (KM Pharma)`, side: "admin", message: req.body.message, internal: req.body.internal, createdAt: new Date() })
  if (!req.body.internal && t.status !== "closed") t.status = "pending"
  await t.save()
  if (!req.body.internal) await notifyOrg(String(t.orgId), { event: "other", title: `Reply on ticket ${t.number}`, body: req.body.message.slice(0, 200) }, "support:use").catch(() => undefined)
  ok(res, await ticketDTO(t))
})
r.post("/support/tickets/:id/priority", requirePermission("support:manage"), validateBody(z.object({ priority: z.enum(["low", "normal", "high", "urgent"]) })), async (req, res) => { const t = await loadTicket(req); t.priority = req.body.priority; await t.save(); ok(res, await ticketDTO(t)) })
r.post("/support/tickets/:id/status", requirePermission("support:manage"), validateBody(z.object({ status: z.enum(["open", "pending", "in_progress", "resolved", "closed"]) })), async (req, res) => { const t = await loadTicket(req); t.status = req.body.status; await t.save(); ok(res, await ticketDTO(t)) })
