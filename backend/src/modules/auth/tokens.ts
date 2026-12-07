import jwt from "jsonwebtoken"
import type { CookieOptions, Request, Response } from "express"
import { env, isProd } from "../../config/env.js"
import { randomToken, safeEqual, sha256 } from "../../lib/crypto.js"
import { redis } from "../../lib/redis.js"
import { AppError } from "../../lib/errors.js"
import { Session } from "../identity/models.js"
import type { Portal } from "../identity/permissions.js"

export const COOKIE: Record<Portal, string> = { seller: "kmp_seller_rt", buyer: "kmp_buyer_rt", admin: "kmp_admin_rt" }
const CLIENT_APP: Record<string, Portal> = { "company-portal": "seller", "buyer-portal": "buyer", "admin-portal": "admin" }

/** Portal from X-Client-App header or body.portal ("company" maps to seller). */
export function portalOf(req: Request): Portal | undefined {
  const h = req.get("x-client-app")
  if (h && CLIENT_APP[h]) return CLIENT_APP[h]
  const b = (req.body as { portal?: string } | undefined)?.portal
  if (b === "company" || b === "seller") return "seller"
  if (b === "buyer" || b === "admin") return b
  return undefined
}

export interface AccessClaims { sub: string; sid: string; portal: Portal; typ: "access" }

export const signAccess = (c: Omit<AccessClaims, "typ">) =>
  jwt.sign({ ...c, typ: "access" }, env.JWT_ACCESS_SECRET, { algorithm: "HS256", expiresIn: env.ACCESS_TOKEN_TTL as jwt.SignOptions["expiresIn"], issuer: "kmpharma", audience: c.portal })

export function verifyAccess(token: string): AccessClaims {
  try {
    const decoded = jwt.decode(token) as { aud?: string } | null
    // Algorithm pinned: tokens signed any other way (none, RS/HS confusion) are rejected.
    const c = jwt.verify(token, env.JWT_ACCESS_SECRET, { algorithms: ["HS256"], issuer: "kmpharma", audience: decoded?.aud }) as AccessClaims
    if (c.typ !== "access") throw new Error("wrong type")
    return c
  } catch {
    throw new AppError("UNAUTHORIZED", "Invalid or expired access token")
  }
}

export const signStepUp = (sub: string, sid: string) => jwt.sign({ sub, sid, typ: "stepup" }, env.JWT_STEPUP_SECRET, { algorithm: "HS256", expiresIn: env.STEP_UP_TTL_SECONDS })
export function verifyStepUp(token: string, sub: string, sid: string) {
  try {
    const c = jwt.verify(token, env.JWT_STEPUP_SECRET, { algorithms: ["HS256"] }) as { sub: string; sid: string; typ: string }
    return c.typ === "stepup" && c.sub === sub && c.sid === sid
  } catch {
    return false
  }
}

const refreshTtlMs = (portal: Portal, remember = true) =>
  portal === "admin" ? env.ADMIN_REFRESH_TOKEN_TTL_HOURS * 3600e3 : remember ? env.REFRESH_TOKEN_TTL_DAYS * 864e5 : 864e5

function cookieOpts(maxAge: number): CookieOptions {
  return { httpOnly: true, secure: isProd, sameSite: "lax", domain: env.COOKIE_DOMAIN, path: "/", maxAge }
}

/** Creates a session and sets the portal's refresh cookie. Refresh token = `<sessionId>.<secret>`. */
export async function startSession(res: Response, req: Request, userId: string, portal: Portal, remember = true) {
  const secret = randomToken()
  const ttl = refreshTtlMs(portal, remember)
  const s = await Session.create({
    userId, portal, tokenHash: sha256(secret), ip: req.ip, userAgent: req.get("user-agent")?.slice(0, 300),
    device: describeDevice(req.get("user-agent")), expiresAt: new Date(Date.now() + ttl),
  })
  res.cookie(COOKIE[portal], `${s.id}.${secret}`, cookieOpts(ttl))
  return { sessionId: s.id as string, accessToken: signAccess({ sub: userId, sid: s.id, portal }) }
}

/**
 * Rotates the refresh secret. Presenting an old secret for a live session is treated as token theft:
 * the session is revoked and the user must sign in again.
 */
export async function rotateSession(req: Request, res: Response, portal: Portal) {
  const raw = req.cookies?.[COOKIE[portal]] as string | undefined
  if (!raw || !raw.includes(".")) throw new AppError("UNAUTHORIZED", "No session")
  const [sid, secret] = raw.split(".")
  const s = await Session.findById(sid).select("+tokenHash")
  if (!s || s.portal !== portal || s.revokedAt || s.expiresAt < new Date()) {
    clearCookie(res, portal)
    throw new AppError("SESSION_EXPIRED", "Session expired")
  }
  if (!safeEqual(s.tokenHash, sha256(secret ?? ""))) {
    s.revokedAt = new Date()
    s.revokedReason = "refresh_token_reuse"
    await s.save()
    await markRevoked(s.id)
    clearCookie(res, portal)
    throw new AppError("SESSION_EXPIRED", "Session revoked for security reasons")
  }
  const next = randomToken()
  s.tokenHash = sha256(next)
  s.lastActiveAt = new Date()
  await s.save()
  res.cookie(COOKIE[portal], `${s.id}.${next}`, cookieOpts(s.expiresAt.getTime() - Date.now()))
  return { userId: String(s.userId), sessionId: s.id as string, accessToken: signAccess({ sub: String(s.userId), sid: s.id, portal }) }
}

export const clearCookie = (res: Response, portal: Portal) => res.clearCookie(COOKIE[portal], { domain: env.COOKIE_DOMAIN, path: "/" })

export async function markRevoked(sid: string) {
  await redis.set(`sess:revoked:${sid}`, "1", "EX", 86400)
}
export const isRevoked = async (sid: string) => (await redis.exists(`sess:revoked:${sid}`)) === 1

export async function revokeSessions(userId: string, opts: { except?: string; reason: string }) {
  const sessions = await Session.find({ userId, revokedAt: null, ...(opts.except ? { _id: { $ne: opts.except } } : {}) })
  for (const s of sessions) {
    s.revokedAt = new Date()
    s.revokedReason = opts.reason
    await s.save()
    await markRevoked(s.id)
  }
}

function describeDevice(ua?: string) {
  if (!ua) return "Unknown device"
  const os = /Windows/.test(ua) ? "Windows" : /Mac OS X/.test(ua) ? "macOS" : /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Linux/.test(ua) ? "Linux" : "Unknown OS"
  const br = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Browser"
  return `${br} on ${os}`
}
