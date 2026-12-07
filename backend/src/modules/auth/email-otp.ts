import crypto from "node:crypto"
import { Router, type Request, type Response } from "express"
import { z } from "zod"
import { isProd, isTest } from "../../config/env.js"
import { logger } from "../../lib/logger.js"
import { randomToken, sha256 } from "../../lib/crypto.js"
import { AppError } from "../../lib/errors.js"
import { ok } from "../../lib/http.js"
import { redis } from "../../lib/redis.js"
import { zEmail } from "../../lib/validators.js"
import { enqueue } from "../../jobs/queues.js"
import { otpLimiter } from "../../middleware/rate-limit.js"
import { validateBody } from "../../middleware/validate.js"
import { User } from "../identity/models.js"
import type { Portal } from "../identity/permissions.js"
import { recordLogin, sessionPayload } from "./auth.service.js"
import { portalOf } from "./tokens.js"

/**
 * Email one-time codes (OTP) for the buyer and company portals.
 *  - purpose "login":  passwordless sign-in. The emailed 6-digit code is the ONLY thing that signs the user in.
 *  - purpose "signup": proves ownership of the email before an organization account can be created.
 *
 * Properties: CSPRNG 6-digit code · stored only as a salted SHA-256 hash · 10-minute expiry · single use ·
 * 5 wrong attempts invalidate the code · 60-second resend cooldown · identical responses whether or not an account
 * exists (no enumeration) · MFA still required afterwards for accounts that enabled it · not available for admins.
 */

type OtpPortal = Extract<Portal, "seller" | "buyer">
type Purpose = "login" | "signup"
const TTL = 600, COOLDOWN = 60, MAX_ATTEMPTS = 5, SIGNUP_TOKEN_TTL = 1800
const key = (purpose: Purpose, portal: string, email: string) => `otp:${purpose}:${portal}:${sha256(email)}`
const hashCode = (code: string, salt: string) => sha256(`${salt}:${code}`)

/** Test-only outbox so tests can read the code that would have been emailed. */
export const __otpOutbox = new Map<string, string>()

function otpPortal(req: Request): OtpPortal {
  const p = portalOf(req)
  if (p !== "buyer" && p !== "seller") throw new AppError("BAD_REQUEST", "Email codes are available for the buyer and company portals only")
  return p
}

async function sendCode(purpose: Purpose, portal: OtpPortal, email: string) {
  const k = key(purpose, portal, email)
  const cool = `${k}:cooldown`
  if (!(await redis.set(cool, "1", "EX", COOLDOWN, "NX"))) return // silently ignore rapid resends (same response)
  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, "0")
  const salt = randomToken(12)
  await redis.set(k, JSON.stringify({ h: hashCode(code, salt), salt, attempts: 0 }), "EX", TTL)
  if (isTest) __otpOutbox.set(`${purpose}:${email}`, code)
  // Local development without a mail server (no Docker/Mailpit): show the code in the API log. Never in production.
  if (!isProd && !isTest) logger.warn(`[dev only] email ${purpose} code for ${email}: ${code}`)
  const what = purpose === "login" ? "sign in to" : "verify your email for"
  await enqueue("email", "send", { to: email, subject: `${code} is your KM Pharma code`, text: `Use ${code} to ${what} KM Pharma.\n\nThe code expires in 10 minutes and can be used once. If you didn't request it, you can ignore this email; nobody can sign in without it.` })
}

/** Verifies and CONSUMES a code. Throws on wrong/expired codes; after 5 wrong tries the code is destroyed. */
async function checkCode(purpose: Purpose, portal: OtpPortal, email: string, code: string) {
  const k = key(purpose, portal, email)
  const raw = await redis.get(k)
  if (!raw) throw new AppError("UNAUTHORIZED", "This code has expired. Request a new one.")
  const st = JSON.parse(raw) as { h: string; salt: string; attempts: number }
  const good = crypto.timingSafeEqual(Buffer.from(st.h), Buffer.from(hashCode(code, st.salt)))
  if (!good) {
    st.attempts++
    if (st.attempts >= MAX_ATTEMPTS) { await redis.del(k); throw new AppError("UNAUTHORIZED", "Too many wrong codes. Request a new one.") }
    await redis.set(k, JSON.stringify(st), "KEEPTTL")
    throw new AppError("UNAUTHORIZED", `Incorrect code. ${MAX_ATTEMPTS - st.attempts} attempt(s) left.`)
  }
  // Single use: delete atomically; if another request consumed it first, fail.
  if ((await redis.del(k)) !== 1) throw new AppError("UNAUTHORIZED", "This code was already used. Request a new one.")
}

export async function consumeSignupEmailToken(token: string, portal: Portal, email: string) {
  const raw = await redis.getdel(`otp:signup-token:${sha256(token)}`)
  if (!raw) throw new AppError("UNAUTHORIZED", "Email verification expired. Verify your email again.", [{ field: "owner.email", message: "Verify again" }])
  const t = JSON.parse(raw) as { email: string; portal: Portal }
  if (t.portal !== portal || t.email !== email.toLowerCase()) throw new AppError("VALIDATION_ERROR", "Email must match the verified address", [{ field: "owner.email", message: "Must match the verified email" }])
}

export const emailOtpRouter = Router()
const sendSchema = z.object({ email: zEmail, purpose: z.enum(["login", "signup"]) })
const verifySchema = sendSchema.extend({ code: z.string().regex(/^\d{6}$/, "Enter the 6-digit code") })

emailOtpRouter.post("/email-otp/send", otpLimiter, validateBody(sendSchema), async (req: Request, res: Response) => {
  const portal = otpPortal(req)
  const { email, purpose } = req.body as z.infer<typeof sendSchema>
  const user = await User.findOne({ kind: portal, email }).select("status").lean()
  if (purpose === "login" && user && user.status === "active") await sendCode("login", portal, email)
  if (purpose === "signup") {
    if (!user) await sendCode("signup", portal, email)
    else await enqueue("email", "send", { to: email, subject: "You already have a KM Pharma account", text: "Someone tried to register with this email. You already have an account. Sign in instead, or reset your password if you forgot it." })
  }
  // Identical response in every case (no account enumeration).
  ok(res, { sent: true, expiresInSeconds: TTL, resendAfterSeconds: COOLDOWN })
})

emailOtpRouter.post("/email-otp/verify", otpLimiter, validateBody(verifySchema), async (req: Request, res: Response) => {
  const portal = otpPortal(req)
  const { email, code, purpose } = req.body as z.infer<typeof verifySchema>
  await checkCode(purpose, portal, email, code)
  if (purpose === "signup") {
    const token = randomToken(24)
    await redis.set(`otp:signup-token:${sha256(token)}`, JSON.stringify({ email, portal }), "EX", SIGNUP_TOKEN_TTL)
    return ok(res, { verified: true, emailToken: token })
  }
  const user = await User.findOne({ kind: portal, email }).select("+mfa.secretEnc")
  if (!user || user.status !== "active") throw new AppError("UNAUTHORIZED", "This code has expired. Request a new one.")
  if (user.mfa?.enabled) {
    if (Number((await redis.get(`mfa:fail:${user._id}`)) ?? 0) >= 10) throw new AppError("RATE_LIMITED", "Too many attempts. Try again later.")
    const challengeId = randomToken(16)
    await redis.set(`mfa:challenge:${challengeId}`, JSON.stringify({ userId: String(user._id), portal, remember: false, attempts: 0 }), "EX", 300)
    return ok(res, { twoFactorRequired: true, challengeId, method: "totp" })
  }
  // The code proved mailbox control, so the email is verified from now on.
  if (!user.emailVerified) { user.emailVerified = true; await user.save() }
  await recordLogin(req, email, true, { userId: String(user._id), portal, reason: "email_otp" })
  ok(res, await sessionPayload(res, req, user as never, portal, false))
})
