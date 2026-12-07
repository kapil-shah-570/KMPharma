import crypto from "node:crypto"
import argon2 from "argon2"
import { Router, type Request, type Response } from "express"
import jwt from "jsonwebtoken"
import { env, isProd, isTest } from "../../config/env.js"
import { randomToken, sha256 } from "../../lib/crypto.js"
import { AppError } from "../../lib/errors.js"
import { logger } from "../../lib/logger.js"
import { redis } from "../../lib/redis.js"
import { authLimiter } from "../../middleware/rate-limit.js"
import { appendAudit } from "../audit/audit.model.js"
import { User } from "../identity/models.js"
import type { Portal } from "../identity/permissions.js"
import { recordLogin, sessionPayload } from "./auth.service.js"
import { isRevoked, revokeSessions, verifyAccess } from "./tokens.js"

/**
 * "Continue with Google" for the buyer and company portals (OAuth 2.0 authorization code + PKCE, OpenID Connect).
 *
 * Security properties:
 *  - Code exchange and ID-token verification happen server-side; the client secret never reaches the browser.
 *  - ID token checked against Google's JWKS: signature (RS256), issuer, audience, expiry, nonce and email_verified.
 *  - `state` is single-use (Redis GETDEL) AND bound to an httpOnly cookie in the initiating browser → no login CSRF.
 *  - PKCE (S256) protects the code if the redirect is intercepted.
 *  - Redirect targets are fixed per portal + a validated same-site `next` path → no open redirect.
 *  - Linking to an existing account requires Google's verified email. If that account's email was never verified,
 *    its password is replaced and its sessions revoked (defeats "pre-registration" account takeover).
 *  - MFA still applies: users with MFA enabled must enter their code after Google.
 *  - Not available for the admin portal (password + mandatory TOTP only).
 */

type GooglePortal = Extract<Portal, "seller" | "buyer">
const APP_URL: Record<GooglePortal, () => string> = { seller: () => env.COMPANY_APP_URL, buyer: () => env.BUYER_APP_URL }
const DEFAULT_NEXT: Record<GooglePortal, string> = { seller: "/dashboard", buyer: "/account" }
const STATE_COOKIE = "kmp_oauth_state"
const STATE_TTL = 600
const SIGNUP_TTL = 1800
const ISSUERS = ["https://accounts.google.com", "accounts.google.com"]

export const googleEnabled = () => !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET)
const b64url = (b: Buffer) => b.toString("base64url")
const safeNext = (n: unknown, portal: GooglePortal) =>
  typeof n === "string" && n.startsWith("/") && !n.startsWith("//") && !n.startsWith("/\\") && !/[\r\n\t]/.test(n) && n.length < 500 ? n : DEFAULT_NEXT[portal]
const parsePortal = (p: unknown): GooglePortal | null => (p === "buyer" ? "buyer" : p === "seller" || p === "company" ? "seller" : null)

/* ------------------------------- Google key set (cached per Cache-Control) ------------------------------- */
let jwks: { keys: Map<string, crypto.KeyObject>; expires: number } | null = null
async function googleKey(kid: string) {
  if (!jwks || jwks.expires < Date.now() || !jwks.keys.has(kid)) {
    const r = await fetch("https://www.googleapis.com/oauth2/v3/certs", { signal: AbortSignal.timeout(8000) })
    if (!r.ok) throw new Error("Could not fetch Google signing keys")
    const body = (await r.json()) as { keys: (crypto.JsonWebKey & { kid: string })[] }
    const maxAge = Number(/max-age=(\d+)/.exec(r.headers.get("cache-control") ?? "")?.[1] ?? 3600)
    jwks = { keys: new Map(body.keys.map((k) => [k.kid, crypto.createPublicKey({ key: k, format: "jwk" })])), expires: Date.now() + maxAge * 1000 }
  }
  const key = jwks.keys.get(kid)
  if (!key) throw new Error("Unknown Google signing key")
  return key
}

export interface GoogleIdentity { sub: string; email: string; name?: string; picture?: string }

/** Verifies a Google ID token. Exported for tests (which inject a verifier). */
export let verifyIdToken = async (idToken: string, nonce: string): Promise<GoogleIdentity> => {
  const decoded = jwt.decode(idToken, { complete: true })
  if (!decoded || typeof decoded === "string" || decoded.header.alg !== "RS256" || !decoded.header.kid) throw new Error("Malformed ID token")
  const claims = jwt.verify(idToken, await googleKey(decoded.header.kid), { algorithms: ["RS256"], audience: env.GOOGLE_CLIENT_ID, issuer: ISSUERS, clockTolerance: 30 }) as jwt.JwtPayload & { email?: string; email_verified?: boolean; nonce?: string; name?: string; picture?: string }
  if (!claims.nonce || claims.nonce !== nonce) throw new Error("Nonce mismatch")
  if (!claims.sub || !claims.email || claims.email_verified !== true) throw new Error("Google email is not verified")
  return { sub: claims.sub, email: claims.email.toLowerCase(), name: claims.name, picture: claims.picture }
}
export const __setVerifierForTests = (fn: typeof verifyIdToken) => { if (isTest) verifyIdToken = fn }

/** Exchanges the authorization code (with the PKCE verifier) for tokens. Overridable in tests. */
export let exchangeCode = async (code: string, verifier: string): Promise<string> => {
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, signal: AbortSignal.timeout(10_000),
    body: new URLSearchParams({ code, client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, redirect_uri: env.GOOGLE_REDIRECT_URI, grant_type: "authorization_code", code_verifier: verifier }),
  })
  const body = (await r.json().catch(() => ({}))) as { id_token?: string; error?: string }
  if (!r.ok || !body.id_token) throw new Error(`Google token exchange failed: ${body.error ?? r.status}`)
  return body.id_token
}
export const __setExchangeForTests = (fn: typeof exchangeCode) => { if (isTest) exchangeCode = fn }

/* ------------------------------- Sign-up tokens for brand-new users ------------------------------- */
export async function consumeGoogleSignup(token: string, portal: Portal) {
  const raw = await redis.getdel(`oauth:signup:${sha256(token)}`)
  if (!raw) throw new AppError("UNAUTHORIZED", "Your Google sign-up link expired. Continue with Google again.")
  const g = JSON.parse(raw) as GoogleIdentity & { portal: Portal }
  if (g.portal !== portal) throw new AppError("UNAUTHORIZED", "This Google sign-up was started for a different portal")
  return { sub: g.sub, email: g.email, name: g.name }
}

/* ------------------------------- Routes ------------------------------- */
export const googleRouter = Router()

googleRouter.get("/providers", (_req, res) => res.json({ success: true, data: { google: googleEnabled() } }))

/** Creates single-use state (+ PKCE/nonce) bound to this browser by an httpOnly cookie; returns Google's consent URL. */
async function beginFlow(res: Response, portal: GooglePortal, next: string, linkUserId?: string) {
  const state = randomToken(24), nonce = randomToken(24), verifier = randomToken(48)
  await redis.set(`oauth:state:${sha256(state)}`, JSON.stringify({ portal, nonce, verifier, next, linkUserId }), "EX", STATE_TTL)
  // Binds the flow to THIS browser: the callback must present the same state in a cookie.
  res.cookie(STATE_COOKIE, state, { httpOnly: true, secure: isProd, sameSite: "lax", maxAge: STATE_TTL * 1000, path: `${env.API_PREFIX}/auth/google` })
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth")
  url.search = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID, redirect_uri: env.GOOGLE_REDIRECT_URI, response_type: "code", scope: "openid email profile",
    state, nonce, code_challenge: b64url(crypto.createHash("sha256").update(verifier).digest()), code_challenge_method: "S256", prompt: "select_account",
  }).toString()
  res.setHeader("Cache-Control", "no-store")
  return url.toString()
}

googleRouter.get("/google/start", authLimiter, async (req: Request, res: Response) => {
  const portal = parsePortal(req.query.portal)
  if (!portal) throw new AppError("BAD_REQUEST", "Google sign-in is available for the buyer and company portals only")
  if (!googleEnabled()) return res.redirect(303, `${APP_URL[portal]()}/login?error=google_disabled`)
  res.redirect(303, await beginFlow(res, portal, safeNext(req.query.next, portal)))
})

/* ---------- Connect / disconnect Google from account settings (signed-in users of the buyer & company portals) ---------- */
const SETTINGS_PATH: Record<GooglePortal, string> = { seller: "/settings/security", buyer: "/account/settings/security" }

/** Authenticates a buyer/seller access token (admins never use Google sign-in). */
async function signedInUser(req: Request) {
  const h = req.get("authorization")
  if (!h?.startsWith("Bearer ")) throw new AppError("UNAUTHORIZED", "Authentication required")
  const c = verifyAccess(h.slice(7))
  if (c.portal !== "buyer" && c.portal !== "seller") throw new AppError("FORBIDDEN", "Google sign-in is available for the buyer and company portals only")
  if (await isRevoked(c.sid)) throw new AppError("SESSION_EXPIRED", "Session has been revoked")
  const user = await User.findOne({ _id: c.sub, kind: c.portal, status: "active" }).select("+googleSub +passwordHash")
  if (!user) throw new AppError("UNAUTHORIZED", "Account not found")
  return { user, portal: c.portal as GooglePortal }
}

/** Returns the Google consent URL; the browser navigates there and comes back to the settings page. */
googleRouter.post("/google/link", authLimiter, async (req: Request, res: Response) => {
  const { user, portal } = await signedInUser(req)
  if (!googleEnabled()) throw new AppError("BAD_REQUEST", "Google sign-in isn't configured on this server yet")
  if (user.googleSub) throw new AppError("CONFLICT", "A Google account is already connected")
  res.json({ success: true, data: { url: await beginFlow(res, portal, SETTINGS_PATH[portal], String(user._id)) } })
})

/** Removing a sign-in method needs the account password (a stolen session alone cannot do it). */
googleRouter.post("/google/unlink", authLimiter, async (req: Request, res: Response) => {
  const { user, portal } = await signedInUser(req)
  const password = typeof req.body?.password === "string" ? req.body.password.slice(0, 200) : ""
  if (!user.googleSub) throw new AppError("INVALID_STATE", "No Google account is connected")
  if (!password || !(await argon2.verify(user.passwordHash, password).catch(() => false))) {
    throw new AppError("VALIDATION_ERROR", "Incorrect password. If you signed up with Google, set a password first with \"Forgot password\".", [{ field: "password", message: "Incorrect password" }])
  }
  await User.updateOne({ _id: user._id }, { $unset: { googleSub: 1 } })
  await appendAudit({ actor: { id: String(user._id), name: user.name, type: portal }, action: "auth.google_unlinked", entity: { type: "user", id: String(user._id), label: user.email }, ip: req.ip })
  res.json({ success: true, data: { googleLinked: false } })
})

googleRouter.get("/google/callback", authLimiter, async (req: Request, res: Response) => {
  const state = typeof req.query.state === "string" ? req.query.state : ""
  const cookieState = req.cookies?.[STATE_COOKIE]
  res.clearCookie(STATE_COOKIE, { path: `${env.API_PREFIX}/auth/google` })
  const raw = state ? await redis.getdel(`oauth:state:${sha256(state)}`) : null
  // Unknown/replayed state or a callback that did not start in this browser: do not leak details.
  if (!raw || !cookieState || !crypto.timingSafeEqual(Buffer.from(sha256(cookieState)), Buffer.from(sha256(state)))) {
    return res.redirect(303, `${env.BUYER_APP_URL}/login?error=google_state`)
  }
  const st = JSON.parse(raw) as { portal: GooglePortal; nonce: string; verifier: string; next: string; linkUserId?: string }
  const app = APP_URL[st.portal]()
  const fail = (code: string) => res.redirect(303, `${app}/login?error=${code}&next=${encodeURIComponent(st.next)}`)
  if (typeof req.query.error === "string" || typeof req.query.code !== "string") return fail("google_cancelled")

  let g: GoogleIdentity
  try {
    g = await verifyIdToken(await exchangeCode(req.query.code, st.verifier), st.nonce)
  } catch (e) {
    logger.warn({ err: (e as Error).message }, "google sign-in failed")
    return fail("google_failed")
  }

  // Connect flow started from account settings: attach this Google identity to the signed-in user, then go back.
  if (st.linkUserId) {
    const done = (result: string) => res.redirect(303, `${app}${st.next}?google=${result}`)
    const me = await User.findOne({ _id: st.linkUserId, kind: st.portal, status: "active" }).select("+googleSub")
    if (!me) return done("failed")
    if (g.email !== me.email.toLowerCase()) return done("email_mismatch") // keeps one identity per email
    if (await User.exists({ kind: st.portal, googleSub: g.sub, _id: { $ne: me._id } })) return done("in_use")
    if (me.googleSub && me.googleSub !== g.sub) return done("in_use")
    me.googleSub = g.sub
    me.emailVerified = true
    await me.save()
    await appendAudit({ actor: { id: String(me._id), name: me.name, type: st.portal }, action: "auth.google_linked", entity: { type: "user", id: String(me._id), label: me.email }, ip: req.ip })
    return done("linked")
  }

  let user = await User.findOne({ kind: st.portal, googleSub: g.sub }).select("+googleSub +mfa.secretEnc")
  if (!user) {
    user = await User.findOne({ kind: st.portal, email: g.email }).select("+googleSub +mfa.secretEnc")
    if (user?.googleSub && user.googleSub !== g.sub) return fail("google_mismatch")
    if (user) {
      // Link Google to the existing account. Google has proved control of the mailbox.
      const takeoverRisk = !user.emailVerified
      user.googleSub = g.sub
      user.emailVerified = true
      if (takeoverRisk) {
        // Someone may have pre-registered this email with a password: that password and its sessions are void now.
        user.passwordHash = await argon2.hash(randomToken(32), { type: argon2.argon2id })
        await revokeSessions(String(user._id), { reason: "google_link_unverified_email" })
      }
      await user.save()
      await appendAudit({ actor: { id: String(user._id), name: user.name, type: st.portal }, action: "auth.google_linked", entity: { type: "user", id: String(user._id), label: user.email }, changes: takeoverRisk ? [{ field: "password", from: "set", to: "reset (email was unverified)" }] : undefined, ip: req.ip })
    }
  }

  if (!user) {
    // Brand-new user: hand off to organization registration with a short-lived, single-use proof of the email.
    const token = randomToken(24)
    await redis.set(`oauth:signup:${sha256(token)}`, JSON.stringify({ ...g, portal: st.portal }), "EX", SIGNUP_TTL)
    const q = new URLSearchParams({ google: token, email: g.email, name: g.name ?? "" })
    return res.redirect(303, `${app}/register?${q.toString()}`)
  }
  if (user.status === "suspended" || user.status === "disabled") { await recordLogin(req, user.email, false, { userId: String(user._id), portal: st.portal, reason: "suspended_google" }); return fail("account_disabled") }
  if (user.status === "invited") return fail("invite_pending")

  if (user.mfa?.enabled) {
    if (Number((await redis.get(`mfa:fail:${user._id}`)) ?? 0) >= 10) return fail("too_many_attempts")
    const challengeId = randomToken(16)
    await redis.set(`mfa:challenge:${challengeId}`, JSON.stringify({ userId: String(user._id), portal: st.portal, remember: true, attempts: 0 }), "EX", 300)
    return res.redirect(303, `${app}/login?mfa=${challengeId}&next=${encodeURIComponent(st.next)}`)
  }
  await recordLogin(req, user.email, true, { userId: String(user._id), portal: st.portal, reason: "google" })
  await sessionPayload(res, req, user as never, st.portal, true) // sets the httpOnly refresh cookie
  res.redirect(303, `${app}${st.next}`)
})
