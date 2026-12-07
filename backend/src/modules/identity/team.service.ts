import { Router } from "express"
import { z } from "zod"
import { AppError, forbidden, notFound } from "../../lib/errors.js"
import { created, ok } from "../../lib/http.js"
import { paginate } from "../../lib/query.js"
import { zEmail, zId } from "../../lib/validators.js"
import { invalidatePrincipal, requirePermission, requireStepUp } from "../../middleware/auth.js"
import { actorOf, ctxOf, type Ctx } from "../../middleware/context.js"
import { parse } from "../../middleware/validate.js"
import { appendAudit } from "../audit/audit.model.js"
import { createInvite, resendInvite } from "../auth/auth.service.js"
import { revokeSessions } from "../auth/tokens.js"
import { assertOwnFiles, fileRefs } from "../files/files.service.js"
import { notifyAdmins } from "../notifications/notify.js"
import { Branch, License, Member, Role, User } from "./models.js"
import { OWNER_ROLE, PERMISSIONS_BY_PORTAL, ROLE_PRESETS, sanitizePermissions, type Portal } from "./permissions.js"

/** Resolves role → permissions. Custom roles must belong to the same org; grants never exceed the portal's set. */
async function resolveRole(ctx: Ctx, portal: Portal, role: string, roleId?: string, permissions?: string[]) {
  if (role === OWNER_ROLE[portal]) throw forbidden(`The ${role} role cannot be assigned by invitation`)
  if (roleId) {
    const r = await Role.findOne({ _id: roleId, portal, $or: [{ orgId: ctx.orgId ?? null }, { system: true }] })
    if (!r) throw notFound("Role")
    return { role: r.key, roleId: String(r._id), permissions: sanitizePermissions(portal, permissions?.length ? permissions.filter((p) => r.permissions.includes(p)) : r.permissions) }
  }
  const preset = ROLE_PRESETS[portal][role]
  if (!preset) throw new AppError("VALIDATION_ERROR", "Unknown role", [{ field: "role", message: "Invalid role" }])
  // Explicit permissions may only narrow the preset.
  const perms = permissions?.length ? permissions.filter((p) => preset.includes(p)) : [...preset]
  return { role, roleId: undefined, permissions: sanitizePermissions(portal, perms) }
}

/** Branch / warehouse scopes must belong to the caller's own organization (and the caller's own scope, if limited). */
async function assertScopes(ctx: Ctx, branchIds?: string[], warehouseIds?: string[]) {
  const uniq = (xs: string[]) => [...new Set(xs)]
  if (branchIds?.length) {
    if ((await Branch.countDocuments({ _id: { $in: uniq(branchIds) }, orgId: ctx.orgId })) !== uniq(branchIds).length) throw notFound("Branch")
    if (ctx.branchIds.length && branchIds.some((b) => !ctx.branchIds.includes(b))) throw forbidden("You can only assign branches you have access to")
  }
  if (warehouseIds?.length) {
    const { Warehouse } = await import("../inventory/inventory.models.js")
    if ((await Warehouse.countDocuments({ _id: { $in: uniq(warehouseIds) }, orgId: ctx.orgId })) !== uniq(warehouseIds).length) throw notFound("Warehouse")
    if (ctx.warehouseIds.length && warehouseIds.some((w) => !ctx.warehouseIds.includes(w))) throw forbidden("You can only assign warehouses you have access to")
  }
}

/** Nobody can grant permissions they don't hold themselves. */
function assertCanGrant(ctx: Ctx, perms: string[]) {
  const missing = perms.filter((p) => !ctx.permissions.has(p))
  if (missing.length) throw forbidden(`You cannot grant permissions you don't have: ${missing.slice(0, 5).join(", ")}`)
}

type UserLean = Awaited<ReturnType<typeof loadUsers>> extends Map<string, infer U> ? U : never
async function loadUsers(ids: unknown[]) {
  const us = await User.find({ _id: { $in: ids } }).lean()
  return new Map(us.map((u) => [String(u._id), u]))
}
async function memberDTO(m: InstanceType<typeof Member>, users?: Map<string, UserLean>) {
  const u = users ? users.get(String(m.userId)) : (await loadUsers([m.userId])).get(String(m.userId))
  return {
    id: String(m.userId), memberId: String(m._id), name: u?.name, email: u?.email, phone: u?.phone, status: u?.status, role: m.role, roleId: m.roleId ? String(m.roleId) : undefined,
    permissions: m.permissions, branchIds: m.branchIds.map(String), warehouseIds: m.warehouseIds.map(String), twoFactorEnabled: !!u?.mfa?.enabled,
    lastLoginAt: u?.lastLoginAt, invitedAt: m.createdAt, createdAt: m.createdAt,
  }
}

const inviteSchema = z.object({ name: z.string().trim().min(2).max(120), email: zEmail, role: z.string().min(2).max(60), roleId: zId.optional(), permissions: z.array(z.string().max(60)).max(100).optional(), branchIds: z.array(zId).max(100).optional(), warehouseIds: z.array(zId).max(100).optional() })
const updateSchema = inviteSchema.pick({ role: true, roleId: true, permissions: true, branchIds: true, warehouseIds: true }).partial().extend({ status: z.enum(["active", "suspended"]).optional() })

/** Employees router shared by all portals. `admin` routes additionally require step-up for privilege changes. */
export function teamRouter(portal: Portal, perm: string) {
  const r = Router()
  const scope = (ctx: Ctx) => ({ portal, ...(portal === "admin" ? {} : { orgId: ctx.orgId }) })

  r.get("/", requirePermission(perm), async (req, res) => {
    const ctx = ctxOf(req)
    // Only plain strings are accepted from the query (arrays/objects from ?a[]=x are ignored).
    const raw = req.query as Record<string, unknown>
    const str = (v: unknown) => (typeof v === "string" ? v.slice(0, 100) : undefined)
    const q = { ...Object.fromEntries(Object.entries(raw).filter(([, v]) => typeof v === "string")), search: str(raw.search), status: ["active", "invited", "disabled", "suspended"].includes(String(raw.status)) ? String(raw.status) : undefined } as Record<string, string>
    const extra: Record<string, unknown> = {}
    if (q.search || q.status) {
      const users = await User.find({ kind: portal, ...(q.status && q.status !== "all" ? { status: q.status } : {}), ...(q.search ? { $or: [{ name: new RegExp(q.search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i") }, { email: new RegExp(q.search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i") }] } : {}) }).select("_id").limit(1000).lean()
      extra.userId = { $in: users.map((u) => u._id) }
    }
    const { items, meta } = await paginate(Member, { ...q, search: undefined, status: undefined }, { filters: { role: { path: "role" } }, sort: { createdAt: "createdAt" } }, { ...scope(ctx), ...extra })
    const users = await loadUsers(items.map((m) => m.userId))
    ok(res, await Promise.all(items.map((m) => memberDTO(m, users))), meta)
  })

  r.get("/:id", requirePermission(perm), async (req, res) => {
    const m = await Member.findOne({ userId: String(req.params.id), ...scope(ctxOf(req)) })
    if (!m) throw notFound("Employee")
    ok(res, await memberDTO(m))
  })

  const guard = portal === "admin" ? [requirePermission(perm), requireStepUp] : [requirePermission(perm)]

  r.post("/", ...guard, async (req, res) => {
    const ctx = ctxOf(req)
    const b = parse(inviteSchema, req.body)
    const rr = await resolveRole(ctx, portal, b.role, b.roleId, b.permissions)
    assertCanGrant(ctx, rr.permissions)
    await assertScopes(ctx, b.branchIds, b.warehouseIds)
    const user = await createInvite({ portal, orgId: ctx.orgId, email: b.email, name: b.name, ...rr, branchIds: b.branchIds, warehouseIds: b.warehouseIds, invitedBy: ctx.userId })
    await appendAudit({ actor: actorOf(ctx), action: "employee.invited", entity: { type: "user", id: String(user._id), label: b.email }, changes: [{ field: "role", from: null, to: rr.role }], stepUp: ctx.stepUp, ip: ctx.ip })
    const m = await Member.findOne({ userId: user._id })
    created(res, await memberDTO(m!))
  })

  r.patch("/:id", ...guard, async (req, res) => {
    const ctx = ctxOf(req)
    const b = parse(updateSchema, req.body)
    const m = await Member.findOne({ userId: String(req.params.id), ...scope(ctx) })
    if (!m) throw notFound("Employee")
    if (String(m.userId) === ctx.userId) throw forbidden("You cannot change your own role or status")
    if (m.role === OWNER_ROLE[portal]) throw forbidden("The owner account cannot be modified here")
    const before = { role: m.role, permissions: [...m.permissions] }
    if (b.role || b.roleId || b.permissions) {
      const rr = await resolveRole(ctx, portal, b.role ?? m.role, b.roleId, b.permissions)
      assertCanGrant(ctx, rr.permissions)
      m.role = rr.role
      m.roleId = rr.roleId as never
      m.permissions = rr.permissions
    }
    await assertScopes(ctx, b.branchIds, b.warehouseIds)
    if (b.branchIds) m.branchIds = b.branchIds as never
    if (b.warehouseIds) m.warehouseIds = b.warehouseIds as never
    await m.save()
    if (b.status) {
      await User.updateOne({ _id: m.userId }, { status: b.status })
      if (b.status === "suspended") await revokeSessions(String(m.userId), { reason: "account_change" })
    }
    await invalidatePrincipal(String(m.userId))
    await appendAudit({ actor: actorOf(ctx), action: "employee.updated", entity: { type: "user", id: String(m.userId) }, changes: [{ field: "role", from: before.role, to: m.role }, { field: "permissions", from: before.permissions.length, to: m.permissions.length }, ...(b.status ? [{ field: "status", from: null, to: b.status }] : [])], stepUp: ctx.stepUp, ip: ctx.ip })
    ok(res, await memberDTO(m))
  })

  r.post("/:id/resend-invite", requirePermission(perm), async (req, res) => {
    const m = await Member.findOne({ userId: String(req.params.id), ...scope(ctxOf(req)) })
    if (!m) throw notFound("Employee")
    await resendInvite(String(m.userId))
    ok(res, { sent: true })
  })

  r.delete("/:id", ...guard, async (req, res) => {
    const ctx = ctxOf(req)
    const m = await Member.findOne({ userId: String(req.params.id), ...scope(ctx) })
    if (!m) throw notFound("Employee")
    if (String(m.userId) === ctx.userId || m.role === OWNER_ROLE[portal]) throw forbidden("This account cannot be removed")
    await User.updateOne({ _id: m.userId }, { status: "disabled" })
    await revokeSessions(String(m.userId), { reason: "account_change" })
    await invalidatePrincipal(String(m.userId))
    await appendAudit({ actor: actorOf(ctx), action: "employee.removed", entity: { type: "user", id: String(m.userId) }, stepUp: ctx.stepUp, ip: ctx.ip })
    ok(res, { id: String(req.params.id) })
  })
  return r
}

/** Roles: system presets + org custom roles. */
export function rolesRouter(portal: Portal, perm: string) {
  const r = Router()
  const schema = z.object({ name: z.string().trim().min(2).max(60), description: z.string().max(300).optional(), permissions: z.array(z.string()).min(1).max(100) })
  r.get("/", requirePermission(perm), async (req, res) => {
    const ctx = ctxOf(req)
    const custom = await Role.find({ portal, orgId: ctx.orgId ?? null, system: false }).lean()
    const presets = Object.entries(ROLE_PRESETS[portal]).map(([key, permissions]) => ({ id: key, key, name: key.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()), permissions, system: true }))
    ok(res, [...presets, ...custom.map((c) => ({ ...c, id: String(c._id), _id: undefined }))], { page: 1, limit: 100, total: presets.length + custom.length, totalPages: 1 })
  })
  r.get("/permissions", requirePermission(perm), (_req, res) => ok(res, PERMISSIONS_BY_PORTAL[portal]))
  r.post("/", requirePermission(perm), ...(portal === "admin" ? [requireStepUp] : []), async (req, res) => {
    const ctx = ctxOf(req)
    const b = parse(schema, req.body)
    const perms = sanitizePermissions(portal, b.permissions)
    assertCanGrant(ctx, perms)
    const role = await Role.create({ portal, orgId: ctx.orgId, key: `custom_${Date.now().toString(36)}`, name: b.name, description: b.description, permissions: perms })
    await appendAudit({ actor: actorOf(ctx), action: "role.created", entity: { type: "role", id: String(role._id), label: role.name }, stepUp: ctx.stepUp, ip: ctx.ip })
    created(res, role)
  })
  r.patch("/:id", requirePermission(perm), ...(portal === "admin" ? [requireStepUp] : []), async (req, res) => {
    const ctx = ctxOf(req)
    const b = parse(schema.partial(), req.body)
    const role = await Role.findOne({ _id: String(req.params.id), portal, orgId: ctx.orgId ?? null, system: false })
    if (!role) throw notFound("Role")
    if (b.permissions) {
      role.permissions = sanitizePermissions(portal, b.permissions)
      assertCanGrant(ctx, role.permissions)
    }
    if (b.name) role.name = b.name
    if (b.description !== undefined) role.description = b.description
    await role.save()
    // Members on this role get the updated permissions immediately.
    const members = await Member.find({ roleId: role._id })
    for (const m of members) { m.permissions = role.permissions; await m.save(); await invalidatePrincipal(String(m.userId)) }
    await appendAudit({ actor: actorOf(ctx), action: "role.updated", entity: { type: "role", id: String(role._id), label: role.name }, stepUp: ctx.stepUp, ip: ctx.ip })
    ok(res, role)
  })
  return r
}

/** Org licenses (seller/buyer self-service). Files are private; verification happens on the admin side. */
export function licensesRouter(kind: "seller" | "buyer", perm: string) {
  const r = Router()
  const schema = z.object({ type: z.string().trim().min(2).max(80), number: z.string().trim().min(2).max(80), issuedBy: z.string().trim().max(120).optional(), issuedAt: z.string().optional(), expiresAt: z.string().regex(/^\d{4}-\d{2}-\d{2}/), branchId: zId.optional(), fileId: zId })
  const dto = async (ls: InstanceType<typeof License>[]) => {
    const files = await fileRefs(ls.map((l) => l.fileId))
    return ls.map((l) => ({ ...(l.toJSON() as object), file: files.get(String(l.fileId)) }))
  }
  r.get("/", async (req, res) => {
    const ls = await License.find({ orgId: ctxOf(req).orgId, status: { $ne: "withdrawn" } }).sort({ createdAt: -1 })
    ok(res, await dto(ls))
  })
  r.post("/", requirePermission(perm), async (req, res) => {
    const ctx = ctxOf(req)
    const b = parse(schema, req.body)
    await assertOwnFiles(ctx, [b.fileId], ["license"])
    if (new Date(b.expiresAt) <= new Date()) throw new AppError("VALIDATION_ERROR", "License is already expired", [{ field: "expiresAt", message: "Must be in the future" }])
    const l = await License.create({ ...b, issuedAt: b.issuedAt ? new Date(b.issuedAt) : undefined, expiresAt: new Date(b.expiresAt), orgId: ctx.orgId, orgKind: kind })
    await appendAudit({ actor: actorOf(ctx), action: "license.submitted", entity: { type: "license", id: String(l._id), label: `${b.type} ${b.number}` }, ip: ctx.ip })
    await notifyAdmins({ event: "compliance.notice", title: "License submitted for review", body: `${b.type} ${b.number}`, link: `/compliance/licenses/${l._id}` }, kind === "seller" ? "companies:verify" : "buyers:verify").catch(() => undefined)
    created(res, (await dto([l]))[0])
  })
  r.delete("/:id", requirePermission(perm), async (req, res) => {
    const ctx = ctxOf(req)
    const l = await License.findOne({ _id: String(req.params.id), orgId: ctx.orgId })
    if (!l) throw notFound("License")
    if (l.status === "verified") throw new AppError("INVALID_STATE", "Verified licenses cannot be withdrawn; submit a replacement instead")
    l.status = "withdrawn"
    await l.save()
    ok(res, { id: String(req.params.id) })
  })
  return r
}
