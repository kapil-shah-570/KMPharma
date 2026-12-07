import { Router, type Request } from "express"
import { z } from "zod"
import { crud } from "../lib/crud.js"
import { AppError, forbidden, invalidState, notFound } from "../lib/errors.js"
import { created, ok } from "../lib/http.js"
import { toMajor } from "../lib/money.js"
import { oid, withTransaction } from "../lib/mongo.js"
import { escapeRegex, paginate } from "../lib/query.js"
import { zDate, zId, zMoney, zText } from "../lib/validators.js"
import { authenticate, invalidateOrgPrincipals, invalidatePrincipal, requirePermission, requireStepUp } from "../middleware/auth.js"
import { actorOf, ctxOf, type Ctx } from "../middleware/context.js"
import { parse, validateBody } from "../middleware/validate.js"
import { bumpOnWrite } from "../middleware/response-cache.js"
import { AuditLog, appendAudit, verifyChain } from "../modules/audit/audit.model.js"
import { effectiveEligibility, organizationDTO } from "../modules/auth/auth.service.js"
import { revokeSessions } from "../modules/auth/tokens.js"
import { Category, MasterItem, Product, ProductChange } from "../modules/catalog/catalog.models.js"
import { productDTO } from "../modules/catalog/product.routes.js"
import { disputeDTO, disputeMessage, resolveDispute, returnDTO } from "../modules/commerce/aftersales.service.js"
import { ComplianceNotice, Dispute, Recall, ReturnRequest } from "../modules/commerce/models.js"
import { activeRules, invalidateRules, RegulatoryRule } from "../modules/compliance/rules.model.js"
import { FileObject } from "../modules/files/file.model.js"
import { toFileRef } from "../modules/files/files.service.js"
import { Branch, License, Member, Organization, User } from "../modules/identity/models.js"
import { rolesRouter, teamRouter } from "../modules/identity/team.service.js"
import { initiateRecall, notifyRecallBuyers } from "../modules/inventory/inventory.routes.js"
import { notifyOrg } from "../modules/notifications/notify.js"
import { OrderEvent, SellerOrder } from "../modules/orders/order.models.js"
import * as orders from "../modules/orders/order.service.js"
import { eligibilityFromLicenses } from "../modules/pricing/eligibility.js"
import { getSettings, invalidateSettings, PlatformSettings } from "../modules/settings/settings.model.js"
import { reportsRouter } from "../modules/reports/reports.routes.js"
import { adminFinanceRouter } from "./admin-finance.routes.js"

export const adminRouter = Router()
// Admin writes (verification, moderation, categories, suspensions) can change the public catalogue.
adminRouter.use(authenticate("admin"), bumpOnWrite)
const P = (id: unknown) => String(id)
const reasonBody = validateBody(z.object({ reason: z.string().trim().min(3).max(2000) }))

/* ------------------------------- Organizations (companies & buyers) ------------------------------- */
const orgPerm = (kind: "seller" | "buyer", what: "read" | "verify" | "suspend") => (kind === "seller" ? `companies:${what}` : `buyers:${what}`)

type OrgStats = { licenses: { status: string; expiresAt?: Date | null }[]; members: number; orders: number; gmv: number }
/** Batched stats for many organizations: 4 queries in total regardless of page size. */
async function orgStats(orgs: InstanceType<typeof Organization>[]): Promise<Map<string, OrgStats>> {
  const ids = orgs.map((o) => o._id)
  const [lic, mem, sell, buy] = await Promise.all([
    License.find({ orgId: { $in: ids }, status: { $ne: "withdrawn" } }).select("orgId status expiresAt").lean(),
    Member.aggregate([{ $match: { orgId: { $in: ids } } }, { $group: { _id: "$orgId", n: { $sum: 1 } } }]),
    SellerOrder.aggregate([{ $match: { sellerOrgId: { $in: ids } } }, { $group: { _id: "$sellerOrgId", n: { $sum: 1 }, t: { $sum: "$total" } } }]),
    SellerOrder.aggregate([{ $match: { buyerOrgId: { $in: ids } } }, { $group: { _id: "$buyerOrgId", n: { $sum: 1 }, t: { $sum: "$total" } } }]),
  ])
  const out = new Map<string, OrgStats>(orgs.map((o) => [String(o._id), { licenses: [], members: 0, orders: 0, gmv: 0 }]))
  for (const l of lic) out.get(String(l.orgId))?.licenses.push(l)
  for (const m of mem) { const x = out.get(String(m._id)); if (x) x.members = m.n }
  for (const r of [...sell, ...buy]) { const x = out.get(String(r._id)); if (x) { x.orders = r.n; x.gmv = r.t } }
  return out
}

async function orgSummary(o: InstanceType<typeof Organization>, pre?: Map<string, OrgStats>) {
  const st = (pre ?? (await orgStats([o]))).get(String(o._id))!
  const licenses = st.licenses, members = st.members
  const orderStats = [{ n: st.orders, t: st.gmv }]
  const j = o.toJSON() as Record<string, unknown>
  return { ...j, eligibility: effectiveEligibility(o), licenseSummary: { total: licenses.length, verified: licenses.filter((l) => l.status === "verified").length, pending: licenses.filter((l) => l.status === "pending").length, expiringSoon: licenses.filter((l) => l.expiresAt && +l.expiresAt - Date.now() < 30 * 864e5).length }, members, orders: orderStats[0]?.n ?? 0, gmv: toMajor(orderStats[0]?.t ?? 0), openRiskFlags: o.riskFlags.filter((r) => r.status === "open").length }
}

function orgRouter(kind: "seller" | "buyer") {
  const r = Router()
  r.get("/", requirePermission(orgPerm(kind, "read")), async (req, res) => {
    const { items, meta } = await paginate(Organization, req.query as Record<string, unknown>, { search: ["legalName", "registrationNumber", "panVatNumber", "email"], filters: { status: { path: "status" }, type: { path: "type" }, province: { path: "address.province" } }, sort: { createdAt: "createdAt", legalName: "legalName", riskScore: "riskScore" }, dateField: "createdAt" }, { kind })
    const pre = await orgStats(items)
    ok(res, await Promise.all(items.map((o) => orgSummary(o, pre))), meta)
  })
  const load = async (req: Request) => { const o = await Organization.findOne({ _id: P(req.params.id), kind }); if (!o) throw notFound(kind === "seller" ? "Company" : "Buyer"); return o }
  r.get("/:id", requirePermission(orgPerm(kind, "read")), async (req, res) => { const o = await load(req); const [dto, sum] = await Promise.all([organizationDTO(String(o._id)), orgSummary(o)]); ok(res, { ...dto, ...sum, licenses: dto?.licenses }) })
  r.get("/:id/employees", requirePermission(orgPerm(kind, "read")), async (req, res) => {
    const o = await load(req)
    const ms = await Member.find({ orgId: o._id }).lean()
    const us = await User.find({ _id: { $in: ms.map((m) => m.userId) } }).select("name email phone status lastLoginAt mfa.enabled").lean()
    const by = new Map(us.map((u) => [String(u._id), u]))
    ok(res, ms.map((m) => { const u = by.get(String(m.userId)); return { id: String(m.userId), name: u?.name, email: u?.email, status: u?.status, role: m.role, lastLoginAt: u?.lastLoginAt, twoFactorEnabled: !!u?.mfa?.enabled } }))
  })
  r.get("/:id/performance", requirePermission(orgPerm(kind, "read")), async (req, res) => {
    const o = await load(req)
    const m = kind === "seller" ? { sellerOrgId: o._id } : { buyerOrgId: o._id }
    const [stats] = await SellerOrder.aggregate([{ $match: m }, { $group: { _id: null, orders: { $sum: 1 }, delivered: { $sum: { $cond: [{ $in: ["$status", ["delivered", "completed"]] }, 1, 0] } }, cancelled: { $sum: { $cond: [{ $in: ["$status", ["cancelled", "rejected"]] }, 1, 0] } }, gmv: { $sum: "$total" }, lead: { $avg: { $cond: [{ $ifNull: ["$deliveredAt", false] }, { $subtract: ["$deliveredAt", "$placedAt"] }, null] } } } }])
    const [disputes, returns] = await Promise.all([Dispute.countDocuments(kind === "seller" ? { sellerOrgId: o._id } : { buyerOrgId: o._id }), ReturnRequest.countDocuments(kind === "seller" ? { sellerOrgId: o._id } : { buyerOrgId: o._id })])
    const monthly = await SellerOrder.aggregate([{ $match: m }, { $group: { _id: { $dateToString: { format: "%Y-%m", date: "$placedAt" } }, gmv: { $sum: "$total" }, orders: { $sum: 1 } } }, { $sort: { _id: 1 } }, { $limit: 24 }])
    ok(res, { orders: stats?.orders ?? 0, fulfilmentRate: stats?.orders ? Math.round((stats.delivered / stats.orders) * 1000) / 10 : 0, cancellationRate: stats?.orders ? Math.round((stats.cancelled / stats.orders) * 1000) / 10 : 0, gmv: toMajor(stats?.gmv ?? 0), avgLeadDays: stats?.lead ? Math.round((stats.lead / 864e5) * 10) / 10 : null, disputes, returns, monthly: monthly.map((x) => ({ month: x._id, gmv: toMajor(x.gmv), orders: x.orders })) })
  })

  /** State machine for verification. Suspension revokes all sessions and requires step-up. */
  const transition = (action: string, from: string[], to: string, perm: "verify" | "suspend", opts: { stepUp?: boolean; requireReason?: boolean } = {}) => {
    const mw = [requirePermission(orgPerm(kind, perm)), ...(opts.stepUp ? [requireStepUp] : [])]
    r.post(`/:id/${action}`, ...mw, async (req, res) => {
      const ctx = ctxOf(req)
      const b = parse(z.object({ reason: opts.requireReason ? z.string().trim().min(3).max(2000) : z.string().trim().max(2000).optional(), documents: z.array(z.string().max(120)).max(20).optional() }), req.body)
      const o = await load(req)
      if (!from.includes(o.status)) throw invalidState(`Cannot ${action} an organization that is ${o.status}`)
      if (to === "verified") {
        const rules = await activeRules()
        const verified = await License.find({ orgId: o._id, status: "verified", expiresAt: { $gt: new Date() } }).distinct("type")
        const required = rules.requiredLicenses[o.type] ?? []
        const missing = required.filter((t) => !verified.includes(t))
        if (missing.length) throw invalidState(`Verify required licenses first: ${missing.join(", ")}`)
        if (kind === "buyer") o.eligibility = eligibilityFromLicenses(o.type, verified, rules.requiredLicenses) as never
        o.verifiedAt = new Date()
      }
      const before = o.status
      o.status = to as typeof o.status
      o.statusReason = b.reason
      await o.save()
      await invalidateOrgPrincipals(String(o._id))
      if (to === "suspended") {
        const ms = await Member.find({ orgId: o._id }).select("userId").lean()
        for (const m of ms) await revokeSessions(String(m.userId), { reason: "org_suspended" })
        if (kind === "seller") await Product.updateMany({ orgId: o._id, status: "active" }, { status: "suspended", statusReason: "Seller suspended" })
      }
      if (action === "reactivate" && kind === "seller") await Product.updateMany({ orgId: o._id, status: "suspended", statusReason: "Seller suspended" }, { status: "active", statusReason: null })
      if (action === "request-documents") await ComplianceNotice.create({ orgId: o._id, orgName: o.legalName, orgKind: kind, type: "documents_request", subject: "Additional documents required", body: `${b.reason ?? ""}${b.documents?.length ? `\nRequested: ${b.documents.join(", ")}` : ""}`, dueAt: new Date(Date.now() + 14 * 864e5), createdBy: { id: ctx.userId, name: ctx.name } })
      await appendAudit({ actor: actorOf(ctx), action: `organization.${action}`, entity: { type: "organization", id: String(o._id), label: o.legalName }, reason: b.reason, changes: [{ field: "status", from: before, to }], stepUp: ctx.stepUp, ip: ctx.ip })
      await notifyOrg(String(o._id), { event: "org.status", title: `Account ${to.replace("_", " ")}`, body: b.reason ?? (to === "verified" ? "Your organization has been verified. You now have full access." : ""), critical: true }).catch(() => undefined)
      ok(res, await orgSummary(o))
    })
  }
  transition("approve", ["pending", "documents_requested"], "verified", "verify")
  transition("reject", ["pending", "documents_requested"], "rejected", "verify", { requireReason: true })
  transition("request-documents", ["pending", "verified"], "documents_requested", "verify", { requireReason: true })
  transition("suspend", ["verified", "expired", "pending", "documents_requested"], "suspended", "suspend", { stepUp: true, requireReason: true })
  transition("reactivate", ["suspended"], "verified", "suspend", { stepUp: true, requireReason: true })

  r.post("/:id/risk-flags", requirePermission(orgPerm(kind, "verify")), validateBody(z.object({ severity: z.enum(["low", "medium", "high"]), type: z.string().trim().min(2).max(60), description: z.string().trim().min(5).max(2000) })), async (req, res) => {
    const ctx = ctxOf(req)
    const o = await load(req)
    o.riskFlags.push({ ...req.body, raisedBy: { id: ctx.userId, name: ctx.name } })
    o.riskScore = o.riskFlags.filter((f) => f.status === "open").reduce((a, f) => a + ({ low: 10, medium: 30, high: 60 }[f.severity as "low"] ?? 0), 0)
    await o.save()
    await appendAudit({ actor: actorOf(ctx), action: "organization.risk_flagged", entity: { type: "organization", id: String(o._id), label: o.legalName }, reason: req.body.description, ip: ctx.ip })
    ok(res, await orgSummary(o))
  })
  r.patch("/:id/risk-flags/:flagId", requirePermission(orgPerm(kind, "verify")), validateBody(z.object({ resolution: z.string().trim().min(3).max(2000) })), async (req, res) => {
    const ctx = ctxOf(req)
    const o = await load(req)
    const f = o.riskFlags.id(P(req.params.flagId))
    if (!f) throw notFound("Risk flag")
    f.status = "resolved"; f.resolution = req.body.resolution; f.resolvedAt = new Date()
    o.riskScore = o.riskFlags.filter((x) => x.status === "open").reduce((a, x) => a + ({ low: 10, medium: 30, high: 60 }[x.severity as "low"] ?? 0), 0)
    await o.save()
    await appendAudit({ actor: actorOf(ctx), action: "organization.risk_resolved", entity: { type: "organization", id: String(o._id), label: o.legalName }, reason: req.body.resolution, ip: ctx.ip })
    ok(res, await orgSummary(o))
  })
  if (kind === "buyer") {
    /** Overrides can only RESTRICT license-derived eligibility (effectiveEligibility ANDs them). */
    r.patch("/:id/eligibility", requirePermission("buyers:limits"), requireStepUp, validateBody(z.object({ overrides: z.object({ otc: z.literal(false).optional(), prescription: z.literal(false).optional(), controlled: z.literal(false).optional(), narcotic: z.literal(false).optional(), wholesaleResale: z.literal(false).optional() }).strict(), reason: z.string().trim().min(3).max(1000) })), async (req, res) => {
      const ctx = ctxOf(req)
      const o = await load(req)
      const before = effectiveEligibility(o)
      o.eligibilityOverrides = req.body.overrides
      o.markModified("eligibilityOverrides")
      await o.save()
      await invalidateOrgPrincipals(String(o._id))
      await appendAudit({ actor: actorOf(ctx), action: "buyer.eligibility_restricted", entity: { type: "organization", id: String(o._id), label: o.legalName }, reason: req.body.reason, changes: [{ field: "eligibility", from: before, to: effectiveEligibility(o) }], stepUp: true, ip: ctx.ip })
      ok(res, await orgSummary(o))
    })
    r.patch("/:id/limits", requirePermission("buyers:limits"), requireStepUp, validateBody(z.object({ monthlyValue: zMoney.nullable().optional(), perOrderValue: zMoney.nullable().optional(), controlledMonthlyQty: z.number().int().min(0).nullable().optional(), reason: z.string().trim().min(3).max(1000) })), async (req, res) => {
      const ctx = ctxOf(req)
      const o = await load(req)
      const { reason, ...limits } = req.body
      const before = { ...o.purchaseLimits }
      o.purchaseLimits = { ...o.purchaseLimits, ...Object.fromEntries(Object.entries(limits).map(([k, v]) => [k, v ?? undefined])) } as never
      await o.save()
      await appendAudit({ actor: actorOf(ctx), action: "buyer.limits_changed", entity: { type: "organization", id: String(o._id), label: o.legalName }, reason, changes: [{ field: "purchaseLimits", from: before, to: o.purchaseLimits }], stepUp: true, ip: ctx.ip })
      ok(res, await orgSummary(o))
    })
    r.post("/:id/branches/:branchId/:action", requirePermission("buyers:verify"), async (req, res) => {
      const action = parse(z.enum(["approve", "suspend", "reactivate"]), req.params.action)
      const o = await load(req)
      const b = await Branch.findOneAndUpdate({ _id: P(req.params.branchId), orgId: o._id }, { status: action === "suspend" ? "suspended" : "active" }, { new: true })
      if (!b) throw notFound("Branch")
      await appendAudit({ actor: actorOf(ctxOf(req)), action: `branch.${action}`, entity: { type: "branch", id: String(b._id), label: b.name } })
      ok(res, b)
    })
  }
  return r
}
adminRouter.use("/companies", orgRouter("seller"))
adminRouter.use("/buyers", orgRouter("buyer"))
adminRouter.get("/organizations", requirePermission("companies:read"), async (req, res) => {
  const { items, meta } = await paginate(Organization, req.query as Record<string, unknown>, { search: ["legalName", "registrationNumber", "panVatNumber"], filters: { kind: { path: "kind" }, status: { path: "status" } } })
  ok(res, items.map((o) => ({ id: String(o._id), name: o.legalName, kind: o.kind, type: o.type, status: o.status })), meta)
})

/* ------------------------------- Licenses & documents ------------------------------- */
adminRouter.get("/licenses", requirePermission("compliance:read"), async (req, res) => {
  const q = req.query as Record<string, string>
  const scope: Record<string, unknown> = { status: { $ne: "withdrawn" } }
  if (q.expiring) scope.expiresAt = { $gt: new Date(), $lte: new Date(Date.now() + Number(q.expiring) * 864e5) }
  const { items, meta } = await paginate(License, q, { search: ["number", "type", "issuedBy"], filters: { status: { path: "status" }, orgKind: { path: "orgKind" }, type: { path: "type" }, orgId: { path: "orgId", type: "id" } }, sort: { submittedAt: "submittedAt", expiresAt: "expiresAt" }, defaultSort: "submittedAt" }, scope)
  const orgs = await Organization.find({ _id: { $in: items.map((l) => l.orgId) } }).select("legalName type kind").lean()
  const by = new Map(orgs.map((o) => [String(o._id), o]))
  ok(res, items.map((l) => ({ ...(l.toJSON() as object), organization: { id: String(l.orgId), name: by.get(String(l.orgId))?.legalName, type: by.get(String(l.orgId))?.type, kind: l.orgKind } })), meta)
})
async function recomputeEligibility(orgId: unknown) {
  const o = await Organization.findById(orgId)
  if (!o || o.kind !== "buyer") return
  const rules = await activeRules()
  const verified = await License.find({ orgId: o._id, status: "verified", expiresAt: { $gt: new Date() } }).distinct("type")
  o.eligibility = eligibilityFromLicenses(o.type, verified, rules.requiredLicenses) as never
  await o.save()
  await invalidateOrgPrincipals(String(o._id))
}
adminRouter.post("/licenses/:id/verify", requirePermission("documents:view"), validateBody(z.object({ method: z.enum(["registry_lookup", "issuer_confirmation", "manual_inspection"]), reference: z.string().trim().min(2).max(200), notes: zText(2000).optional() })), async (req, res) => {
  const ctx = ctxOf(req)
  const l = await License.findById(P(req.params.id))
  if (!l) throw notFound("License")
  if (!["pending", "rejected"].includes(l.status)) throw invalidState(`License is ${l.status}`)
  if (!l.expiresAt || l.expiresAt <= new Date()) throw invalidState("License has expired")
  if (!ctx.permissions.has(l.orgKind === "seller" ? "companies:verify" : "buyers:verify")) throw forbidden()
  l.status = "verified"
  l.verification = { ...req.body, verifiedBy: { id: ctx.userId, name: ctx.name }, verifiedAt: new Date() }
  await l.save()
  await recomputeEligibility(l.orgId)
  await appendAudit({ actor: actorOf(ctx), action: "license.verified", entity: { type: "license", id: String(l._id), label: `${l.type} ${l.number}` }, changes: [{ field: "method", from: null, to: req.body.method }, { field: "reference", from: null, to: req.body.reference }], ip: ctx.ip })
  ok(res, l)
})
adminRouter.post("/licenses/:id/reject", requirePermission("documents:view"), reasonBody, async (req, res) => {
  const ctx = ctxOf(req)
  const l = await License.findById(P(req.params.id))
  if (!l) throw notFound("License")
  if (!["pending", "verified"].includes(l.status)) throw invalidState(`License is ${l.status}`)
  l.status = "rejected"
  l.rejectionReason = req.body.reason
  await l.save()
  await recomputeEligibility(l.orgId)
  await appendAudit({ actor: actorOf(ctx), action: "license.rejected", entity: { type: "license", id: String(l._id), label: `${l.type} ${l.number}` }, reason: req.body.reason, ip: ctx.ip })
  await notifyOrg(String(l.orgId), { event: "compliance.notice", title: `License rejected: ${l.type}`, body: req.body.reason, critical: true }).catch(() => undefined)
  ok(res, l)
})
/** Confidential documents: short-lived signed URL, every view audited, never a public link. */
adminRouter.get("/documents/:fileId/view", requirePermission("documents:view"), async (req, res) => {
  const ctx = ctxOf(req)
  const f = await FileObject.findById(P(req.params.fileId)).select("+key").lean()
  if (!f) throw notFound("Document")
  await appendAudit({ actor: actorOf(ctx), action: "document.viewed", entity: { type: "file", id: String(f._id), label: f.name }, changes: [{ field: "purpose", from: null, to: f.purpose }], ip: ctx.ip })
  ok(res, await toFileRef(f as never))
})

/* ------------------------------- Products & catalog ------------------------------- */
adminRouter.get("/products", requirePermission("products:read"), async (req, res) => {
  const { items, meta } = await paginate(Product, req.query as Record<string, unknown>, { search: ["name", "genericName", "brandName", "sku", "registrationNumber"], filters: { status: { path: "status" }, prescriptionClass: { path: "prescriptionClass" }, sellerId: { path: "orgId", type: "id" }, categoryId: { path: "categoryId", type: "id" }, restricted: { path: "restricted", type: "bool" }, registration: { path: "registration.status" } }, sort: { submittedAt: "submittedAt", createdAt: "createdAt", name: "name" }, dateField: "createdAt" })
  const sellers = await Organization.find({ _id: { $in: items.map((p) => p.orgId) } }).select("legalName status").lean()
  const by = new Map(sellers.map((s) => [String(s._id), s]))
  ok(res, await Promise.all(items.map(async (p) => ({ ...(await productDTO(p)), seller: { id: String(p.orgId), name: by.get(String(p.orgId))?.legalName, status: by.get(String(p.orgId))?.status } }))), meta)
})
const loadProduct = async (req: Request) => { const p = await Product.findById(P(req.params.id)); if (!p) throw notFound("Product"); return p }
adminRouter.get("/products/:id", requirePermission("products:read"), async (req, res) => { const p = await loadProduct(req); const s = await Organization.findById(p.orgId).select("legalName status").lean(); ok(res, { ...(await productDTO(p)), seller: { id: String(p.orgId), name: s?.legalName, status: s?.status } }) })
adminRouter.get("/products/:id/history", requirePermission("products:read"), async (req, res) => ok(res, await ProductChange.find({ productId: P(req.params.id) }).sort({ createdAt: -1 }).limit(200)))
adminRouter.get("/products/:id/duplicates", requirePermission("products:read"), async (req, res) => {
  const p = await loadProduct(req)
  const dupes = await Product.find({ _id: { $ne: p._id }, $or: [{ equivalenceKey: p.equivalenceKey, orgId: p.orgId }, ...(p.gtin ? [{ gtin: p.gtin }] : []), ...(p.registrationNumber ? [{ registrationNumber: p.registrationNumber, orgId: { $ne: p.orgId } }] : [])] }).select("name sku orgId status gtin registrationNumber").limit(50).lean()
  ok(res, dupes.map((d) => ({ id: String(d._id), name: d.name, sku: d.sku, sellerId: String(d.orgId), status: d.status, reason: d.gtin && d.gtin === p.gtin ? "Same GTIN" : d.registrationNumber === p.registrationNumber ? "Registration number used by another seller" : "Same generic, strength and form from this seller" })))
})
adminRouter.get("/products/duplicate-clusters", requirePermission("products:read"), async (req, res) => {
  const rows = await Product.aggregate([{ $match: { status: { $nin: ["archived", "rejected"] }, gtin: { $nin: [null, ""] } } }, { $group: { _id: "$gtin", ids: { $push: "$_id" }, names: { $push: "$name" }, n: { $sum: 1 } } }, { $match: { n: { $gt: 1 } } }, { $limit: 200 }])
  const data = rows.map((r) => ({ id: r._id, key: r._id, reason: "Same GTIN", productIds: r.ids.map(String), names: r.names, count: r.n }))
  ok(res, data, { page: 1, limit: data.length, total: data.length, totalPages: 1 })
})
const moderate = (action: string, from: string[], to: string | null, opts: { reason?: boolean; stepUp?: boolean; perm?: string } = {}) =>
  adminRouter.post(`/products/:id/${action}`, requirePermission(opts.perm ?? "products:moderate"), ...(opts.stepUp ? [requireStepUp] : []), async (req, res) => {
    const ctx = ctxOf(req)
    const b = parse(z.object({ reason: opts.reason ? z.string().trim().min(3).max(2000) : z.string().max(2000).optional(), allowedBuyerTypes: z.array(z.string()).max(20).optional(), reference: z.string().max(200).optional(), method: z.string().max(60).optional(), masterId: zId.optional() }), req.body)
    const p = await loadProduct(req)
    if (from.length && !from.includes(p.status)) throw invalidState(`Cannot ${action} a ${p.status} product`)
    const before = { status: p.status, restricted: p.restricted, registration: p.registration?.status }
    if (action === "approve") {
      const seller = await Organization.findById(p.orgId).select("status")
      if (seller?.status !== "verified") throw invalidState("Seller is not verified")
      if (["controlled", "narcotic", "prescription"].includes(p.prescriptionClass) && p.registration?.status !== "verified") throw invalidState("Verify the product registration before approving prescription or controlled products")
    }
    if (to) p.status = to as typeof p.status
    if (action === "restrict") { p.restricted = true; p.restriction = { reason: b.reason, allowedBuyerTypes: b.allowedBuyerTypes ?? [] } }
    if (action === "unrestrict") { if (["controlled", "narcotic"].includes(p.prescriptionClass)) throw invalidState("Controlled and narcotic products are always restricted"); p.restricted = false; p.restriction = undefined }
    if (action === "verify-registration") p.registration = { ...p.registration, status: "verified", method: b.method, reference: b.reference, verifiedBy: { id: ctx.userId, name: ctx.name }, verifiedAt: new Date() } as never
    if (action === "invalidate-registration") { p.registration = { ...p.registration, status: "invalid" } as never; if (p.status === "active") p.status = "suspended" }
    if (action === "link-master" && b.masterId) { const m = await MasterItem.findOne({ _id: b.masterId, kind: "generics" }); if (!m) throw notFound("Generic"); p.genericId = m._id; p.genericName = m.name }
    p.statusReason = b.reason ?? p.statusReason
    await p.save()
    await ProductChange.create({ productId: p._id, version: p.version, actor: { id: ctx.userId, name: ctx.name, type: "admin" }, changes: [{ field: action, from: before, to: { status: p.status, restricted: p.restricted, registration: p.registration?.status } }], note: b.reason })
    await appendAudit({ actor: actorOf(ctx), action: `product.${action}`, entity: { type: "product", id: String(p._id), label: p.name }, reason: b.reason, changes: [{ field: "status", from: before.status, to: p.status }], stepUp: ctx.stepUp, ip: ctx.ip })
    await notifyOrg(String(p.orgId), { event: "product.reviewed", title: `Product ${action.replace(/-/g, " ")}: ${p.name}`, body: b.reason ?? "", link: `/products/${p._id}` }, "products:read").catch(() => undefined)
    ok(res, await productDTO(p))
  })
moderate("approve", ["pending_approval"], "active")
moderate("reject", ["pending_approval"], "rejected", { reason: true })
moderate("suspend", ["active", "inactive", "pending_approval"], "suspended", { reason: true, stepUp: true })
moderate("reinstate", ["suspended"], "active", { reason: true })
moderate("restrict", [], null, { reason: true, perm: "compliance:manage" })
moderate("unrestrict", [], null, { reason: true, perm: "compliance:manage" })
moderate("verify-registration", [], null, { perm: "compliance:manage" })
moderate("invalidate-registration", [], null, { reason: true, perm: "compliance:manage" })
moderate("link-master", [], null, { perm: "catalog:manage" })
adminRouter.post("/products/:id/images/:imageId/review", requirePermission("products:moderate"), validateBody(z.object({ decision: z.enum(["approve", "reject"]), reason: zText(500).optional() })), async (req, res) => {
  const p = await loadProduct(req)
  if (!p.imageIds.map(String).includes(P(req.params.imageId))) throw notFound("Image")
  p.imageReviews = { ...(p.imageReviews as object), [P(req.params.imageId)]: { decision: req.body.decision, reason: req.body.reason, at: new Date() } }
  if (req.body.decision === "reject") p.imageIds = p.imageIds.filter((i) => String(i) !== P(req.params.imageId)) as never
  p.markModified("imageReviews")
  await p.save()
  ok(res, await productDTO(p))
})
adminRouter.post("/products/:id/variants/:variantId/:action", requirePermission("products:moderate"), async (req, res) => {
  const action = parse(z.enum(["suspend", "reactivate"]), req.params.action)
  const p = await loadProduct(req)
  const v = p.variants.id(P(req.params.variantId))
  if (!v) throw notFound("Variant")
  v.status = action === "suspend" ? "suspended" : "active"
  await p.save()
  await appendAudit({ actor: actorOf(ctxOf(req)), action: `variant.${action}`, entity: { type: "product", id: String(p._id), label: `${p.name} / ${v.name}` } })
  ok(res, await productDTO(p))
})
adminRouter.post("/products/duplicate-clusters/:id/:action", requirePermission("products:moderate"), validateBody(z.object({ keepId: zId.optional(), reason: zText(500).optional() })), async (req, res) => {
  const action = parse(z.enum(["resolve", "dismiss"]), req.params.action)
  if (action === "resolve" && req.body.keepId) {
    const n = await Product.updateMany({ gtin: P(req.params.id), _id: { $ne: req.body.keepId }, status: { $in: ["active", "pending_approval", "inactive"] } }, { status: "suspended", statusReason: `Duplicate of ${req.body.keepId}` })
    await appendAudit({ actor: actorOf(ctxOf(req)), action: "product.duplicates_resolved", entity: { type: "product", id: req.body.keepId, label: P(req.params.id) }, reason: req.body.reason })
    return ok(res, { suspended: n.modifiedCount })
  }
  ok(res, { dismissed: true })
})

const slug = (s: string) => s.toLowerCase().replace(/[^\w\s-]/g, "").trim().replace(/[\s_]+/g, "-").slice(0, 80)
adminRouter.use("/catalog/categories", crud({
  model: Category, entity: "Category", read: "products:read", write: "catalog:manage", scope: () => ({}), remove: "soft",
  list: { search: ["name", "slug"], filters: { kind: { path: "kind" }, active: { path: "active", type: "bool" }, parentId: { path: "parentId", type: "id" } }, sort: { position: "position", name: "name" }, defaultSort: "position", maxLimit: 500 },
  create: z.object({ name: z.string().trim().min(2).max(120), parentId: zId.optional(), kind: z.enum(["medicine", "medical_equipment", "healthcare_supply"]).default("medicine"), position: z.number().int().min(0).default(0) }),
  update: z.object({ name: z.string().trim().min(2).max(120).optional(), parentId: zId.nullable().optional(), position: z.number().int().min(0).optional(), active: z.boolean().optional() }),
  beforeCreate: async (_ctx, d) => ({ ...d, slug: `${slug(d.name)}${(await Category.exists({ slug: slug(d.name) })) ? `-${Date.now().toString(36)}` : ""}` }),
  beforeUpdate: async (_ctx, d, doc) => { if (d.active === false && (await Product.exists({ categoryId: doc._id, status: "active" }))) throw invalidState("Move active products out of this category first"); if (d.parentId && String(d.parentId) === String(doc._id)) throw new AppError("VALIDATION_ERROR", "A category cannot be its own parent"); return d },
}))
for (const kind of ["generics", "brands", "dosage-forms", "strength-units", "attributes"] as const) {
  adminRouter.use(`/catalog/${kind}`, crud({
    model: MasterItem, entity: `Master ${kind}`, read: "products:read", write: "catalog:manage", scope: () => ({ kind }), stamp: () => ({ kind }), remove: "soft",
    list: { search: ["name"], filters: { status: { path: "status" } }, sort: { name: "name" }, defaultSort: "name", maxLimit: 500 },
    create: z.object({ name: z.string().trim().min(1).max(120), description: z.string().max(500).optional(), aliases: z.array(z.string().max(120)).max(20).optional() }).passthrough(),
    update: z.object({ name: z.string().trim().min(1).max(120).optional(), description: z.string().max(500).optional(), status: z.enum(["active", "inactive"]).optional() }).passthrough(),
  }))
}

/* ------------------------------- Orders, disputes, returns ------------------------------- */
adminRouter.get("/orders", requirePermission("orders:read"), async (req, res) => {
  const { items, meta } = await paginate(SellerOrder, req.query as Record<string, unknown>, { search: ["number", "buyer.name", "seller.name", "poNumber"], filters: { status: { path: "status" }, paymentStatus: { path: "paymentStatus" }, sellerId: { path: "sellerOrgId", type: "id" }, buyerId: { path: "buyerOrgId", type: "id" } }, sort: { placedAt: "placedAt", total: "total" }, defaultSort: "-placedAt", dateField: "placedAt" })
  ok(res, await Promise.all(items.map(async (so) => ({ ...(await orders.sellerOrderDTO(so, false)), seller: { id: String(so.sellerOrgId), name: so.seller?.name } }))), meta)
})
const loadSO = async (req: Request) => { const so = await SellerOrder.findById(P(req.params.id)); if (!so) throw notFound("Order"); return so }
adminRouter.get("/orders/:id", requirePermission("orders:read"), async (req, res) => { const so = await loadSO(req); ok(res, { ...(await orders.sellerOrderDTO(so)), seller: { id: String(so.sellerOrgId), name: so.seller?.name } }) })
adminRouter.post("/orders/:id/notes", requirePermission("orders:read"), validateBody(z.object({ note: z.string().trim().min(2).max(2000) })), async (req, res) => {
  const ctx = ctxOf(req)
  const so = await loadSO(req)
  await OrderEvent.create({ sellerOrderId: so._id, orderId: so.orderId, status: so.status, note: `[Admin note] ${req.body.note}`, actor: { id: ctx.userId, name: ctx.name, side: "admin" } })
  ok(res, await orders.sellerOrderDTO(so))
})
for (const [action, hold] of [["hold", true], ["release", false]] as const) {
  adminRouter.post(`/orders/:id/${action}`, requirePermission("orders:intervene"), reasonBody, async (req, res) => {
    const ctx = ctxOf(req)
    const so = await loadSO(req)
    const { Order } = await import("../modules/orders/order.models.js")
    await Order.updateOne({ _id: so.orderId }, { onHold: hold, holdReason: hold ? req.body.reason : null })
    await OrderEvent.create({ sellerOrderId: so._id, orderId: so.orderId, status: so.status, note: `${hold ? "Placed on hold" : "Released"} by KM Pharma: ${req.body.reason}`, actor: { id: ctx.userId, name: ctx.name, side: "admin" } })
    await appendAudit({ actor: actorOf(ctx), action: `order.${action}`, entity: { type: "seller_order", id: String(so._id), label: so.number }, reason: req.body.reason, ip: ctx.ip })
    for (const org of [so.sellerOrgId, so.buyerOrgId]) await notifyOrg(String(org), { event: "order.updated", title: `Order ${so.number} ${hold ? "on hold" : "released"}`, body: req.body.reason }).catch(() => undefined)
    ok(res, await orders.sellerOrderDTO(so))
  })
}
adminRouter.post("/orders/:id/cancel-sub-order", requirePermission("orders:intervene"), requireStepUp, reasonBody, async (req, res) => {
  const ctx = ctxOf(req)
  const so = await loadSO(req)
  if (!["pending_approval", "pending", "confirmed", "processing", "packed", "cancellation_requested"].includes(so.status)) throw invalidState("Shipped orders must go through returns or disputes")
  const { releaseReservations } = await import("../modules/inventory/stock.service.js")
  const { CreditAccount, Refund, Payment } = await import("../modules/finance/finance.models.js")
  const { nextNumber } = await import("../modules/common/counter.model.js")
  await withTransaction(async (s) => {
    await releaseReservations({ sellerOrderId: so._id }, s)
    if (so.creditUsed) await CreditAccount.updateOne({ sellerOrgId: so.sellerOrgId, buyerOrgId: so.buyerOrgId, used: { $gte: so.total } }, { $inc: { used: -so.total } }, { session: s })
    if (so.paymentStatus === "paid") { const pay = await Payment.findOne({ sellerOrderIds: so._id, status: "success" }).session(s); await Refund.create([{ reference: await nextNumber("RFD", s), sellerOrderId: so._id, orderId: so.orderId, buyerOrgId: so.buyerOrgId, sellerOrgId: so.sellerOrgId, paymentId: pay?._id, amount: so.total, reason: req.body.reason, source: "admin", status: "approved", approvedBy: { id: ctx.userId, name: ctx.name } }], { session: s }) }
    if (so.invoiceId) { const { Invoice } = await import("../modules/finance/finance.models.js"); await Invoice.updateOne({ _id: so.invoiceId, status: { $ne: "void" } }, { $set: { status: "void" } }, { session: s }) }
    so.status = "cancelled"
    await so.save({ session: s })
    await OrderEvent.create([{ sellerOrderId: so._id, orderId: so.orderId, status: "cancelled", note: `Cancelled by KM Pharma: ${req.body.reason}`, actor: { id: ctx.userId, name: ctx.name, side: "admin" } }], { session: s })
    await appendAudit({ actor: actorOf(ctx), action: "order.admin_cancelled", entity: { type: "seller_order", id: String(so._id), label: so.number }, reason: req.body.reason, stepUp: true, ip: ctx.ip }, s)
  })
  ok(res, await orders.sellerOrderDTO(so))
})
adminRouter.post("/orders/:id/cancellation-decision", requirePermission("orders:intervene"), validateBody(z.object({ decision: z.enum(["approve", "decline"]), reason: zText(1000).optional() })), async (req, res) => {
  const so = await loadSO(req)
  // Acts as the seller would, with the admin recorded as actor.
  const ctx = { ...ctxOf(req), orgId: String(so.sellerOrgId) }
  ok(res, await orders.handleCancellation(ctx, String(so._id), req.body.decision, req.body.reason))
})

adminRouter.get("/disputes", requirePermission("disputes:read"), async (req, res) => { const { items, meta } = await paginate(Dispute, req.query as Record<string, unknown>, { search: ["number", "subject", "buyer.name", "supplier.name"], filters: { status: { path: "status" }, assignee: { path: "assignedTo.id" } }, sort: { createdAt: "createdAt", slaDueAt: "slaDueAt" }, dateField: "createdAt" }); ok(res, await Promise.all(items.map((d) => disputeDTO(d, "admin"))), meta) })
const loadDispute = async (req: Request) => { const d = await Dispute.findById(P(req.params.id)); if (!d) throw notFound("Dispute"); return d }
adminRouter.get("/disputes/:id", requirePermission("disputes:read"), async (req, res) => ok(res, await disputeDTO(await loadDispute(req), "admin")))
adminRouter.post("/disputes/:id/assign-to-me", requirePermission("disputes:resolve"), async (req, res) => { const ctx = ctxOf(req); const d = await loadDispute(req); d.assignedTo = { id: ctx.userId, name: ctx.name }; if (d.status === "open" || d.status === "escalated") d.status = "under_review"; await d.save(); ok(res, await disputeDTO(d, "admin")) })
adminRouter.post("/disputes/:id/messages", requirePermission("disputes:resolve"), validateBody(z.object({ message: z.string().trim().min(1).max(5000) })), async (req, res) => ok(res, await disputeMessage(ctxOf(req), await loadDispute(req), "admin", req.body.message)))
adminRouter.post("/disputes/:id/notes", requirePermission("disputes:resolve"), validateBody(z.object({ note: z.string().trim().min(1).max(5000) })), async (req, res) => { const d = await loadDispute(req); await appendAudit({ actor: actorOf(ctxOf(req)), action: "dispute.internal_note", entity: { type: "dispute", id: String(d._id), label: d.number }, reason: req.body.note }); ok(res, await disputeDTO(d, "admin")) })
adminRouter.post("/disputes/:id/request-info", requirePermission("disputes:resolve"), validateBody(z.object({ from: z.enum(["buyer", "seller"]), message: z.string().trim().min(3).max(2000) })), async (req, res) => { const d = await loadDispute(req); await disputeMessage(ctxOf(req), d, "admin", `[Information requested from ${req.body.from}] ${req.body.message}`); await notifyOrg(String(req.body.from === "buyer" ? d.buyerOrgId : d.sellerOrgId), { event: "order.updated", title: `Information requested on ${d.number}`, body: req.body.message }).catch(() => undefined); ok(res, await disputeDTO(d, "admin")) })
adminRouter.post("/disputes/:id/escalate", requirePermission("disputes:resolve"), async (req, res) => { const d = await loadDispute(req); d.status = "escalated"; await d.save(); ok(res, await disputeDTO(d, "admin")) })
adminRouter.post("/disputes/:id/resolve", requirePermission("disputes:resolve"), validateBody(z.object({ resolutionType: z.enum(["refund", "replacement", "no_action", "partial_refund"]), resolution: z.string().trim().min(3).max(2000), refundAmount: zMoney.optional() })), async (req, res) => ok(res, await resolveDispute(ctxOf(req), await loadDispute(req), "admin", req.body)))
adminRouter.get("/returns", requirePermission("orders:read"), async (req, res) => { const { items, meta } = await paginate(ReturnRequest, req.query as Record<string, unknown>, { search: ["number", "order.number", "buyer.name", "supplier.name"], filters: { status: { path: "status" }, type: { path: "type" } }, dateField: "createdAt" }); ok(res, await Promise.all(items.map(returnDTO)), meta) })
adminRouter.get("/returns/:id", requirePermission("orders:read"), async (req, res) => { const r = await ReturnRequest.findById(P(req.params.id)); if (!r) throw notFound("Return"); ok(res, await returnDTO(r)) })
adminRouter.post("/returns/:id/escalate", requirePermission("disputes:resolve"), reasonBody, async (req, res) => { const r = await ReturnRequest.findById(P(req.params.id)); if (!r) throw notFound("Return"); await appendAudit({ actor: actorOf(ctxOf(req)), action: "return.escalated", entity: { type: "return", id: String(r._id), label: r.number }, reason: req.body.reason }); await notifyOrg(String(r.sellerOrgId), { event: "order.updated", title: `KM Pharma escalated return ${r.number}`, body: req.body.reason }, "orders:read").catch(() => undefined); ok(res, await returnDTO(r)) })
adminRouter.post("/returns/:id/quality-report", requirePermission("compliance:manage"), validateBody(z.object({ finding: z.string().trim().min(5).max(5000), initiateRecall: z.boolean().default(false), severity: z.enum(["class_i", "class_ii", "class_iii"]).optional() })), async (req, res) => {
  const ctx = ctxOf(req)
  const r = await ReturnRequest.findById(P(req.params.id))
  if (!r) throw notFound("Return")
  await appendAudit({ actor: actorOf(ctx), action: "return.quality_report", entity: { type: "return", id: String(r._id), label: r.number }, reason: req.body.finding, ip: ctx.ip })
  let recall
  if (req.body.initiateRecall) {
    const batchIds = r.items.map((i) => i.batchId).filter(Boolean).map(String)
    const productId = r.items[0]?.productId
    if (!productId || !batchIds.length) throw invalidState("Return lines have no batch information")
    recall = await initiateRecall({ initiatedBy: "admin", sellerOrgId: String(r.sellerOrgId), productId: String(productId), batchIds: [...new Set(batchIds)], reason: req.body.finding, severity: req.body.severity ?? "class_ii", notifyBuyers: true, actor: actorOf(ctx) as never })
  }
  ok(res, { return: await returnDTO(r), recall })
})

/* ------------------------------- Recalls ------------------------------- */
adminRouter.get("/recalls", requirePermission("compliance:read"), async (req, res) => { const { items, meta } = await paginate(Recall, req.query as Record<string, unknown>, { search: ["number", "productName", "batchNumbers"], filters: { status: { path: "status" }, severity: { path: "severity" }, sellerId: { path: "sellerOrgId", type: "id" } }, dateField: "createdAt" }); ok(res, items, meta) })
adminRouter.get("/recalls/:id", requirePermission("compliance:read"), async (req, res) => { const r = await Recall.findById(P(req.params.id)); if (!r) throw notFound("Recall"); ok(res, r) })
adminRouter.get("/recalls/:id/buyers", requirePermission("compliance:read"), async (req, res) => { const r = await Recall.findById(P(req.params.id)); if (!r) throw notFound("Recall"); ok(res, r.affectedBuyers) })
adminRouter.post("/recalls", requirePermission("recalls:manage"), requireStepUp, validateBody(z.object({ sellerOrgId: zId, productId: zId, batchIds: z.array(zId).min(1).max(50), reason: z.string().trim().min(10).max(2000), severity: z.enum(["class_i", "class_ii", "class_iii"]), notifyBuyers: z.boolean().default(true), instructions: zText(2000).optional() })), async (req, res) => {
  const ctx = ctxOf(req)
  created(res, await initiateRecall({ ...req.body, initiatedBy: "admin", actor: actorOf(ctx) as never }))
})
adminRouter.post("/recalls/:id/notify", requirePermission("recalls:manage"), async (req, res) => { const r = await Recall.findById(P(req.params.id)); if (!r) throw notFound("Recall"); await notifyRecallBuyers(r); ok(res, await Recall.findById(r._id)) })
adminRouter.post("/recalls/:id/regulatory-reports", requirePermission("recalls:manage"), validateBody(z.object({ authority: z.string().trim().min(2).max(120), reference: z.string().trim().min(2).max(120), submittedAt: zDate, fileId: zId.optional() })), async (req, res) => { const r = await Recall.findByIdAndUpdate(P(req.params.id), { $push: { regulatoryReports: req.body } }, { new: true }); if (!r) throw notFound("Recall"); await appendAudit({ actor: actorOf(ctxOf(req)), action: "recall.regulatory_report", entity: { type: "recall", id: String(r._id), label: r.number }, changes: [{ field: "reference", from: null, to: req.body.reference }] }); ok(res, r) })
adminRouter.post("/recalls/:id/close", requirePermission("recalls:manage"), validateBody(z.object({ notes: z.string().trim().min(3).max(2000) })), async (req, res) => { const r = await Recall.findById(P(req.params.id)); if (!r) throw notFound("Recall"); if (r.status === "closed") throw invalidState("Already closed"); r.status = "closed"; r.closedAt = new Date(); r.closureNotes = req.body.notes; await r.save(); await appendAudit({ actor: actorOf(ctxOf(req)), action: "recall.closed", entity: { type: "recall", id: String(r._id), label: r.number }, reason: req.body.notes }); ok(res, r) })

/* ------------------------------- Compliance ------------------------------- */
adminRouter.get("/compliance/summary", requirePermission("compliance:read"), async (_req, res) => {
  const soon = new Date(Date.now() + 30 * 864e5)
  const [pendingLic, expiringLic, expiredLic, pendingOrgs, restricted, openRecalls, notices, invalidReg] = await Promise.all([License.countDocuments({ status: "pending" }), License.countDocuments({ status: "verified", expiresAt: { $gt: new Date(), $lte: soon } }), License.countDocuments({ status: "expired" }), Organization.countDocuments({ status: { $in: ["pending", "documents_requested"] } }), Product.countDocuments({ restricted: true }), Recall.countDocuments({ status: { $ne: "closed" } }), ComplianceNotice.countDocuments({ status: "sent" }), Product.countDocuments({ "registration.status": { $in: ["invalid", "expired"] }, status: "active" })])
  ok(res, { pendingLicenses: pendingLic, expiringLicenses: expiringLic, expiredLicenses: expiredLic, pendingOrganizations: pendingOrgs, restrictedProducts: restricted, openRecalls, openNotices: notices, activeWithInvalidRegistration: invalidReg })
})
/** Suspicious activity: computed from order patterns against configurable thresholds. */
adminRouter.get("/compliance/suspicious", requirePermission("compliance:read"), async (req, res) => {
  const rules = await activeRules()
  const since = new Date(Date.now() - 30 * 864e5)
  const ctrlThreshold = rules.suspicious.controlledUnits30d ?? 500
  const spikeFactor = rules.suspicious.spendSpikeFactor ?? 5
  const ctrl = await SellerOrder.aggregate([{ $match: { placedAt: { $gte: since }, status: { $nin: ["cancelled", "rejected"] } } }, { $unwind: "$items" }, { $match: { "items.product.prescriptionClass": { $in: ["controlled", "narcotic"] } } }, { $group: { _id: "$buyerOrgId", buyer: { $first: "$buyer.name" }, units: { $sum: "$items.quantity" }, orders: { $addToSet: "$_id" } } }, { $match: { units: { $gte: ctrlThreshold } } }])
  const spikes = await SellerOrder.aggregate([{ $match: { placedAt: { $gte: new Date(Date.now() - 120 * 864e5) }, status: { $nin: ["cancelled", "rejected"] } } }, { $group: { _id: "$buyerOrgId", buyer: { $first: "$buyer.name" }, recent: { $sum: { $cond: [{ $gte: ["$placedAt", since] }, "$total", 0] } }, prior: { $sum: { $cond: [{ $lt: ["$placedAt", since] }, "$total", 0] } } } }, { $match: { $expr: { $and: [{ $gt: ["$prior", 0] }, { $gt: ["$recent", { $multiply: [{ $divide: ["$prior", 3] }, spikeFactor] }] }] } } }])
  const { redis } = await import("../lib/redis.js")
  const cleared = new Set(await redis.smembers("suspicious:cleared"))
  const data = [
    ...ctrl.map((c) => ({ id: `ctrl:${c._id}`, type: "controlled_volume", severity: "high", organization: { id: String(c._id), name: c.buyer }, description: `${c.units} controlled/narcotic units in 30 days (threshold ${ctrlThreshold})`, orderCount: c.orders.length, detectedAt: new Date() })),
    ...spikes.map((s) => ({ id: `spike:${s._id}`, type: "spend_spike", severity: "medium", organization: { id: String(s._id), name: s.buyer }, description: `30-day spend NPR ${toMajor(s.recent)} vs NPR ${toMajor(Math.round(s.prior / 3))}/month baseline`, orderCount: null, detectedAt: new Date() })),
  ].filter((x) => !cleared.has(x.id))
  const status = (req.query as Record<string, string>).status
  ok(res, status === "cleared" ? [] : data, { page: 1, limit: data.length, total: data.length, totalPages: 1 })
})
adminRouter.post("/compliance/suspicious/:id/:action", requirePermission("compliance:manage"), validateBody(z.object({ reason: zText(2000).optional(), authority: z.string().max(120).optional(), reference: z.string().max(120).optional() })), async (req, res) => {
  const action = parse(z.enum(["clear", "escalate", "report", "assign-to-me"]), req.params.action)
  const ctx = ctxOf(req)
  const { redis } = await import("../lib/redis.js")
  if (action === "clear") await redis.sadd("suspicious:cleared", P(req.params.id))
  await appendAudit({ actor: actorOf(ctx), action: `suspicious.${action}`, entity: { type: "suspicious_activity", id: P(req.params.id) }, reason: req.body.reason, changes: req.body.reference ? [{ field: "reference", from: null, to: req.body.reference }] : undefined, ip: ctx.ip })
  ok(res, { id: P(req.params.id), action })
})
adminRouter.use("/compliance/notices", crud({
  model: ComplianceNotice, entity: "Compliance notice", read: "compliance:read", write: "compliance:manage", scope: () => ({}),
  list: { search: ["subject", "orgName"], filters: { status: { path: "status" }, type: { path: "type" }, orgId: { path: "orgId", type: "id" } }, dateField: "createdAt" },
  create: z.object({ orgId: zId, type: z.enum(["warning", "documents_request", "suspension_notice", "information"]), subject: z.string().trim().min(3).max(200), body: z.string().trim().min(10).max(5000), dueAt: zDate.optional() }),
  update: z.object({ status: z.enum(["sent", "acknowledged", "resolved"]) }),
  beforeCreate: async (ctx, d) => { const o = await Organization.findById(d.orgId); if (!o) throw notFound("Organization"); await notifyOrg(String(o._id), { event: "compliance.notice", title: d.subject, body: d.body, critical: true }).catch(() => undefined); return { ...d, orgName: o.legalName, orgKind: o.kind, createdBy: { id: ctx.userId, name: ctx.name } } },
}))
adminRouter.get("/compliance/rules", requirePermission("compliance:read"), async (_req, res) => {
  const latest = await RegulatoryRule.aggregate([{ $sort: { key: 1, version: -1 } }, { $group: { _id: "$key", doc: { $first: "$$ROOT" } } }, { $replaceRoot: { newRoot: "$doc" } }, { $sort: { key: 1 } }])
  ok(res, latest.map((r) => ({ ...r, id: String(r._id), _id: undefined })), { page: 1, limit: latest.length, total: latest.length, totalPages: 1 })
})
adminRouter.get("/compliance/rules/:id/versions", requirePermission("compliance:read"), async (req, res) => { const r = await RegulatoryRule.findById(P(req.params.id)); if (!r) throw notFound("Rule"); ok(res, await RegulatoryRule.find({ key: r.key }).sort({ version: -1 })) })
/** Rule changes create a new version (never edit in place). Step-up required: they change who may buy what. */
adminRouter.post("/compliance/rules/:id/versions", requirePermission("compliance:rules"), requireStepUp, validateBody(z.object({ config: z.record(z.unknown()), reason: z.string().trim().min(5).max(2000), effectiveFrom: zDate.optional(), active: z.boolean().default(true) })), async (req, res) => {
  const ctx = ctxOf(req)
  const cur = await RegulatoryRule.findById(P(req.params.id))
  if (!cur) throw notFound("Rule")
  const latest = await RegulatoryRule.findOne({ key: cur.key }).sort({ version: -1 })
  const n = await RegulatoryRule.create({ key: cur.key, name: cur.name, type: cur.type, config: req.body.config, version: (latest?.version ?? 0) + 1, active: req.body.active, effectiveFrom: req.body.effectiveFrom ?? new Date(), reason: req.body.reason, updatedBy: { id: ctx.userId, name: ctx.name } })
  await invalidateRules()
  await appendAudit({ actor: actorOf(ctx), action: "compliance_rule.versioned", entity: { type: "regulatory_rule", id: String(n._id), label: `${n.key} v${n.version}` }, reason: req.body.reason, changes: [{ field: "config", from: latest?.config, to: n.config }], stepUp: true, ip: ctx.ip })
  created(res, n)
})

/* ------------------------------- Audit ------------------------------- */
adminRouter.get("/audit", requirePermission("audit:read"), async (req, res) => {
  const { items, meta } = await paginate(AuditLog as never, req.query as Record<string, unknown>, { search: ["action", "entity.label", "actor.name", "reason"], filters: { action: { path: "action" }, actorId: { path: "actor.id" }, actorType: { path: "actor.type" }, entityType: { path: "entity.type" }, entityId: { path: "entity.id" } }, sort: { seq: "seq", createdAt: "seq" }, defaultSort: "-seq", dateField: "createdAt", maxLimit: 200 })
  ok(res, items.map((a) => a.toJSON()), meta)
})
adminRouter.get("/audit/entity", requirePermission("audit:read"), async (req, res) => {
  const q = parse(z.object({ type: z.string().max(60), id: z.string().max(200) }), req.query)
  ok(res, await AuditLog.find({ "entity.type": q.type, "entity.id": q.id }).sort({ seq: -1 }).limit(200))
})
adminRouter.get("/audit/verify", requirePermission("audit:read"), async (_req, res) => ok(res, await verifyChain()))

/* ------------------------------- Settings ------------------------------- */
const SECTIONS = { marketplace: z.object({ name: z.string().max(120), country: z.string().max(60), currency: z.literal("NPR"), timezone: z.string().max(60), supportEmail: z.string().email().optional(), supportPhone: z.string().max(30).optional() }).partial(), tax: z.object({ vatRate: z.number().min(0).max(100), vatInclusiveDisplay: z.boolean(), tdsOnPayoutPct: z.number().min(0).max(100), taxRegistrationNumber: z.string().max(40) }).partial(), policies: z.object({ product: z.string().max(20000), seller: z.string().max(20000), buyer: z.string().max(20000), returnWindowDays: z.number().int().min(0).max(90), minShelfLifeMonths: z.number().int().min(0).max(60), maxDiscountPct: z.number().min(0).max(100), publicPricing: z.boolean() }).partial(), commission: z.object({ settlementCycle: z.enum(["weekly", "biweekly", "monthly"]), payoutHoldDays: z.number().int().min(0).max(60), minPayout: zMoney }).partial(), notifications: z.object({ emailFrom: z.string().max(200), smsSenderId: z.string().max(20), adminAlertEmails: z.array(z.string().email()).max(20) }).partial(), security: z.object({ sessionTimeoutMinutes: z.number().int().min(15).max(10080), idleTimeoutMinutes: z.number().int().min(5).max(240), passwordMinLength: z.number().int().min(10).max(64), mfaRequiredForAdmins: z.literal(true), mfaRequiredForSellers: z.boolean(), mfaRequiredForBuyers: z.boolean(), ipAllowlist: z.array(z.string().max(60)).max(100), maxLoginAttempts: z.number().int().min(3).max(20) }).partial(), api: z.object({ rateLimitPerMinute: z.number().int().min(60).max(100000), webhookRetries: z.number().int().min(0).max(20) }).partial(), maintenance: z.object({ enabled: z.boolean(), message: z.string().max(500), allowAdmins: z.boolean(), scheduledEnd: zDate.nullable() }).partial() } as const
adminRouter.get("/settings", requirePermission("settings:manage"), async (_req, res) => ok(res, await getSettings()))
adminRouter.patch("/settings/:section", requirePermission("settings:manage"), requireStepUp, async (req, res) => {
  const ctx = ctxOf(req)
  const section = P(req.params.section) as keyof typeof SECTIONS
  if (!Object.hasOwn(SECTIONS, section)) throw notFound("Settings section")
  const { reason, ...rest } = (req.body ?? {}) as Record<string, unknown>
  const data = parse(SECTIONS[section], rest)
  const s = (await PlatformSettings.findById("platform")) ?? new PlatformSettings({ _id: "platform" })
  const before = JSON.parse(JSON.stringify(s.get(section) ?? {}))
  s.set(section, { ...before, ...data })
  s.updatedBy = { id: ctx.userId, name: ctx.name }
  await s.save()
  await invalidateSettings()
  await appendAudit({ actor: actorOf(ctx), action: `settings.${section}_updated`, entity: { type: "settings", id: section }, reason: typeof reason === "string" ? reason.slice(0, 1000) : undefined, changes: Object.keys(data).map((k) => ({ field: `${section}.${k}`, from: before[k], to: (data as Record<string, unknown>)[k] })), stepUp: true, ip: ctx.ip })
  ok(res, await getSettings())
})
adminRouter.put("/settings/api/gateways/:id/credentials", requirePermission("settings:manage"), requireStepUp, validateBody(z.object({ merchantId: z.string().trim().min(2).max(120), secretKey: z.string().trim().min(8).max(500), mode: z.enum(["test", "live"]).optional(), enabled: z.boolean().optional() })), async (req, res) => {
  const ctx = ctxOf(req)
  const id = parse(z.enum(["esewa", "khalti", "connectips"]), req.params.id)
  const { encrypt } = await import("../lib/crypto.js")
  const s = (await PlatformSettings.findById("platform")) ?? new PlatformSettings({ _id: "platform" })
  const prev = (s.api?.gateways ?? []).find((g) => g.id === id)
  const gws = (s.api?.gateways ?? []).filter((g) => g.id !== id)
  req.body.mode ??= prev?.mode ?? "test"
  req.body.enabled ??= prev?.enabled ?? true
  ;(gws as unknown as Record<string, unknown>[]).push({ id, name: id, enabled: req.body.enabled, mode: req.body.mode, merchantIdMasked: `••••${req.body.merchantId.slice(-4)}`, credentialsEnc: encrypt(JSON.stringify({ merchantId: req.body.merchantId, secretKey: req.body.secretKey })) })
  s.set("api.gateways", gws)
  await s.save()
  await invalidateSettings()
  await appendAudit({ actor: actorOf(ctx), action: "settings.gateway_credentials_updated", entity: { type: "settings", id: `gateway:${id}` }, changes: [{ field: "mode", from: null, to: req.body.mode }, { field: "enabled", from: null, to: req.body.enabled }], stepUp: true, ip: ctx.ip })
  ok(res, { id, enabled: req.body.enabled, mode: req.body.mode, merchantIdMasked: `••••${req.body.merchantId.slice(-4)}` })
})

/* ------------------------------- Admin users ------------------------------- */
adminRouter.get("/admins/login-events", requirePermission("admins:manage"), async (req, res) => {
  const { LoginEvent } = await import("../modules/auth/login-event.model.js")
  const { items, meta } = await paginate(LoginEvent, req.query as Record<string, unknown>, { search: ["email", "ip"], filters: { outcome: { path: "outcome" }, userId: { path: "userId", type: "id" } }, dateField: "createdAt" }, { portal: "admin" })
  ok(res, items, meta)
})
adminRouter.use("/admins/roles", rolesRouter("admin", "admins:manage"))
const adminAction = (action: string, fn: (ctx: Ctx, userId: string, body: Record<string, unknown>) => Promise<unknown>, extra: z.ZodTypeAny = z.object({ reason: z.string().trim().min(3).max(1000) })) =>
  adminRouter.post(`/admins/:id/${action}`, requirePermission("admins:manage"), requireStepUp, async (req, res) => {
    const ctx = ctxOf(req)
    const body = parse(extra, req.body) as Record<string, unknown>
    if (P(req.params.id) === ctx.userId) throw forbidden("You cannot perform this action on your own account")
    const m = await Member.findOne({ userId: P(req.params.id), portal: "admin" })
    if (!m) throw notFound("Administrator")
    if (m.role === "super_admin" && ctx.role !== "super_admin") throw forbidden("Only a super admin can change another super admin")
    if (["suspend", "role"].includes(action) && m.role === "super_admin" && (await Member.countDocuments({ portal: "admin", role: "super_admin" })) <= 1) throw forbidden("At least one super admin must remain")
    const out = await fn(ctx, String(m.userId), body)
    await invalidatePrincipal(String(m.userId))
    await appendAudit({ actor: actorOf(ctx), action: `admin.${action}`, entity: { type: "user", id: String(m.userId) }, reason: body.reason as string, stepUp: true, ip: ctx.ip })
    ok(res, out ?? { id: String(m.userId) })
  })
adminAction("suspend", async (_c, id) => { await User.updateOne({ _id: id }, { status: "suspended" }); await revokeSessions(id, { reason: "admin_suspended" }) })
adminAction("reactivate", async (_c, id) => { await User.updateOne({ _id: id, status: "suspended" }, { status: "active" }) })
adminAction("revoke-sessions", async (_c, id) => { await revokeSessions(id, { reason: "admin_revoked" }) })
adminAction("reset-mfa", async (_c, id) => { await User.updateOne({ _id: id }, { $set: { "mfa.enabled": false }, $unset: { "mfa.secretEnc": "", "mfa.recoveryCodeHashes": "" } }); await revokeSessions(id, { reason: "mfa_reset" }) })
adminAction("role", async (ctx, id, b) => {
  const { ROLE_PRESETS, sanitizePermissions } = await import("../modules/identity/permissions.js")
  const preset = ROLE_PRESETS.admin[b.role as string]
  if (!preset) throw new AppError("VALIDATION_ERROR", "Unknown role")
  if (b.role === "super_admin" && ctx.role !== "super_admin") throw forbidden("Only a super admin can grant super admin")
  const missing = preset.filter((p) => !ctx.permissions.has(p))
  if (missing.length) throw forbidden(`You cannot grant permissions you don't have: ${missing.slice(0, 5).join(", ")}`)
  await Member.updateOne({ userId: id }, { role: b.role, permissions: sanitizePermissions("admin", [...preset]) })
}, z.object({ role: z.string().min(2).max(60), reason: z.string().trim().min(3).max(1000) }))
adminAction("resend-invite", async (_c, id) => { const { resendInvite } = await import("../modules/auth/auth.service.js"); await resendInvite(id) }, z.object({ reason: z.string().optional() }))
adminRouter.use("/admins", teamRouter("admin", "admins:manage"))

/* ------------------------------- Global search, finance & platform, reports ------------------------------- */
adminRouter.get("/search", async (req, res) => {
  const ctx = ctxOf(req)
  const q = String(req.query.q ?? "").trim().slice(0, 100)
  if (q.length < 1) return ok(res, { organizations: [], products: [], orders: [] })
  const rx = new RegExp(q.length === 1 ? `^${escapeRegex(q)}` : escapeRegex(q), "i") // 1 char: prefix only
  const [orgs, ps, os] = await Promise.all([
    ctx.permissions.has("companies:read") || ctx.permissions.has("buyers:read") ? Organization.find({ $or: [{ legalName: rx }, { registrationNumber: rx }, { panVatNumber: rx }] }).select("legalName kind status").limit(6).lean() : [],
    ctx.permissions.has("products:read") ? Product.find({ $or: [{ name: rx }, { sku: rx }, { registrationNumber: rx }] }).select("name sku status").limit(6).lean() : [],
    ctx.permissions.has("orders:read") ? SellerOrder.find({ $or: [{ number: rx }, { poNumber: rx }] }).select("number status").limit(6).lean() : [],
  ])
  ok(res, { organizations: orgs.map((o) => ({ id: String(o._id), name: o.legalName, kind: o.kind, status: o.status })), products: ps.map((p) => ({ id: String(p._id), name: p.name, sku: p.sku, status: p.status })), orders: os.map((o) => ({ id: String(o._id), number: o.number, status: o.status })) })
})
adminRouter.use("/", adminFinanceRouter)
adminRouter.use("/", reportsRouter("admin"))
export { oid }
