import type { NextFunction, Request, Response } from "express"
import { AppError } from "../lib/errors.js"
import { redis } from "../lib/redis.js"
import { isRevoked, verifyAccess, verifyStepUp } from "../modules/auth/tokens.js"
import { Member, Organization, User } from "../modules/identity/models.js"
import { OWNER_ROLE, PERMISSIONS_BY_PORTAL, type Portal } from "../modules/identity/permissions.js"
import type { Ctx } from "./context.js"

interface CachedPrincipal {
  name: string; email: string; status: string; role: string; permissions: string[]; orgId?: string; orgKind?: "seller" | "buyer"
  orgStatus?: string; branchIds: string[]; warehouseIds: string[]; mfaEnabled: boolean
}

const cacheKey = (userId: string) => `principal:${userId}`
export const invalidatePrincipal = (userId: string) => redis.del(cacheKey(userId))
export async function invalidateOrgPrincipals(orgId: string) {
  const members = await Member.find({ orgId }).select("userId").lean()
  if (members.length) await redis.del(...members.map((m) => cacheKey(String(m.userId))))
}

/** Loads user + membership + org from DB (cached 60s). Permissions are never read from the token. */
async function loadPrincipal(userId: string): Promise<CachedPrincipal | null> {
  const cached = await redis.get(cacheKey(userId))
  if (cached) return JSON.parse(cached) as CachedPrincipal
  const user = await User.findById(userId).lean()
  if (!user) return null
  const member = await Member.findOne({ userId }).lean()
  const org = member?.orgId ? await Organization.findById(member.orgId).select("kind status").lean() : null
  const p: CachedPrincipal = {
    name: user.name, email: user.email, status: user.status, role: member?.role ?? "none", permissions: member?.permissions ?? [],
    orgId: org ? String(org._id) : undefined, orgKind: org?.kind as "seller" | "buyer" | undefined, orgStatus: org?.status,
    branchIds: (member?.branchIds ?? []).map(String), warehouseIds: (member?.warehouseIds ?? []).map(String), mfaEnabled: !!user.mfa?.enabled,
  }
  await redis.set(cacheKey(userId), JSON.stringify(p), "EX", 60)
  return p
}

/** Requires a valid access token for the given portal and builds req.ctx. */
export function authenticate(portal: Portal) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    const header = req.get("authorization")
    if (!header?.startsWith("Bearer ")) throw new AppError("UNAUTHORIZED", "Authentication required")
    const claims = verifyAccess(header.slice(7))
    if (claims.portal !== portal) throw new AppError("UNAUTHORIZED", "Token not valid for this portal")
    if (await isRevoked(claims.sid)) throw new AppError("SESSION_EXPIRED", "Session has been revoked")
    const p = await loadPrincipal(claims.sub)
    if (!p) throw new AppError("UNAUTHORIZED", "Account not found")
    if (p.status === "suspended" || p.status === "disabled") throw new AppError(portal === "admin" ? "ADMIN_SUSPENDED" : "FORBIDDEN", "Account is disabled")
    if (portal === "admin" && !p.mfaEnabled) throw new AppError("MFA_ENROLMENT_REQUIRED", "Two-factor authentication is required")
    if (portal !== "admin" && p.orgKind && p.orgKind !== portal) throw new AppError("FORBIDDEN", "Wrong portal for this organization")
    const isOwner = p.role === OWNER_ROLE[portal]
    const ctx: Ctx = {
      userId: claims.sub, sessionId: claims.sid, portal, name: p.name, email: p.email, orgId: p.orgId, orgKind: p.orgKind,
      orgStatus: p.orgStatus, role: p.role, permissions: new Set(isOwner ? PERMISSIONS_BY_PORTAL[portal] : p.permissions),
      branchIds: p.branchIds, warehouseIds: p.warehouseIds, ip: req.ip,
      stepUp: !!req.get("x-step-up-token") && verifyStepUp(req.get("x-step-up-token")!, claims.sub, claims.sid),
    }
    req.ctx = ctx
    next()
  }
}

/** All listed permissions are required. */
export const requirePermission = (...perms: string[]) => (req: Request, _res: Response, next: NextFunction) => {
  const c = req.ctx
  if (!c) throw new AppError("UNAUTHORIZED", "Authentication required")
  const missing = perms.filter((p) => !c.permissions.has(p))
  if (missing.length) throw new AppError("FORBIDDEN", `Missing permission: ${missing.join(", ")}`)
  next()
}

/** Sensitive operations: requires a fresh step-up MFA token bound to this session. */
export const requireStepUp = (req: Request, _res: Response, next: NextFunction) => {
  if (!req.ctx?.stepUp) {
    if (req.get("x-step-up-token")) throw new AppError("STEP_UP_INVALID", "Verification expired. Confirm again.")
    throw new AppError("STEP_UP_REQUIRED", "Confirm this action with your authenticator code")
  }
  next()
}

/** Seller/buyer business endpoints require a verified organization. */
export const requireVerifiedOrg = (req: Request, _res: Response, next: NextFunction) => {
  const s = req.ctx?.orgStatus
  if (s === "suspended") throw new AppError("ORG_SUSPENDED", "Your organization is suspended")
  if (s !== "verified" && s !== "expired") throw new AppError("ORG_PENDING_APPROVAL", "Your organization is awaiting verification")
  next()
}

/** Buyers with expired licenses may not purchase regulated goods. */
export const requirePurchasingOrg = (req: Request, _res: Response, next: NextFunction) => {
  if (req.ctx?.orgStatus !== "verified") throw new AppError("NOT_ELIGIBLE", "Purchasing requires a verified organization with valid licenses")
  next()
}
