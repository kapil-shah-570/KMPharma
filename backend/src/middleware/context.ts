import type { Request } from "express"
import type { Portal } from "../modules/identity/permissions.js"

export interface Ctx {
  userId: string
  sessionId: string
  portal: Portal
  name: string
  email: string
  orgId?: string
  orgKind?: "seller" | "buyer"
  orgStatus?: string
  role: string
  permissions: Set<string>
  branchIds: string[]
  warehouseIds: string[]
  stepUp: boolean
  ip?: string
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      ctx?: Ctx
      idempotencyKey?: string
    }
  }
}

/** Returns the authenticated context or throws (use only behind `authenticate`). */
export function ctxOf(req: Request): Ctx {
  if (!req.ctx) throw new Error("ctx missing: route not behind authenticate()")
  return req.ctx
}

/** Tenant id for seller/buyer routes; never taken from client input. */
export function orgOf(req: Request): string {
  const c = ctxOf(req)
  if (!c.orgId) throw new Error("orgId missing in ctx")
  return c.orgId
}

export const actorOf = (c: Ctx) => ({ id: c.userId, name: c.name, type: c.portal, role: c.role, orgId: c.orgId })
