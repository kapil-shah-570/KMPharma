import { zHttpUrl } from "../../lib/ssrf.js"
import { Router, type Request, type Response, type NextFunction } from "express"
import { z } from "zod"
import { AppError } from "../../lib/errors.js"
import { ok } from "../../lib/http.js"
import { BUYER_TYPES, SELLER_TYPES, User } from "../identity/models.js"
import { authenticate, requireStepUp } from "../../middleware/auth.js"
import { ctxOf } from "../../middleware/context.js"
import { authLimiter, otpLimiter } from "../../middleware/rate-limit.js"
import { validateBody } from "../../middleware/validate.js"
import { zAddress, zEmail, zPassword, zPhone } from "../../lib/validators.js"
import { LoginEvent } from "./login-event.model.js"
import { paginate } from "../../lib/query.js"
import { clearCookie, markRevoked, portalOf, rotateSession, verifyAccess } from "./tokens.js"
import { Session } from "../identity/models.js"
import * as auth from "./auth.service.js"
import { consumeGoogleSignup, googleRouter } from "./google.js"
import { consumeSignupEmailToken, emailOtpRouter } from "./email-otp.js"

export const authRouter = Router()
authRouter.use(googleRouter)
authRouter.use(emailOtpRouter)

/** Authenticates using whatever portal the access token was issued for. */
const anyPortal = async (req: Request, res: Response, next: NextFunction) => {
  const h = req.get("authorization")
  if (!h?.startsWith("Bearer ")) throw new AppError("UNAUTHORIZED", "Authentication required")
  const { portal } = verifyAccess(h.slice(7))
  return authenticate(portal)(req, res, next)
}

const requirePortal = (req: Request) => {
  const p = portalOf(req)
  if (!p) throw new AppError("BAD_REQUEST", "Unknown client portal")
  return p
}

const registerSchema = z.object({
  portal: z.enum(["company", "seller", "buyer"]),
  owner: z.object({ name: z.string().trim().min(2).max(120), email: zEmail, phone: zPhone, password: zPassword.optional(), designation: z.string().trim().min(2).max(80) }),
  /** One-time token from the Google sign-in callback for new users (proves the email; replaces the password). */
  googleToken: z.string().regex(/^[A-Za-z0-9_-]{20,80}$/).optional(),
  /** Proof from /auth/email-otp/verify (purpose "signup"): the owner's email was confirmed with a one-time code. */
  emailToken: z.string().regex(/^[A-Za-z0-9_-]{20,80}$/).optional(),
  company: z.object({ legalName: z.string().trim().min(2).max(200), type: z.enum(SELLER_TYPES), registrationNumber: z.string().trim().min(2).max(60), panVatNumber: z.string().trim().regex(/^[0-9A-Za-z-]{6,15}$/), officialEmail: zEmail, phone: zPhone, website: zHttpUrl.optional() }).optional(),
  organization: z.object({ legalName: z.string().trim().min(2).max(200), type: z.enum(BUYER_TYPES), registrationNumber: z.string().trim().min(2).max(60), panVatNumber: z.string().trim().regex(/^[0-9A-Za-z-]{6,15}$/), email: zEmail, phone: zPhone, website: zHttpUrl.optional() }).optional(),
  address: zAddress,
  acceptTerms: z.literal(true),
}).refine((v) => (v.portal === "buyer" ? !!v.organization : !!v.company), { message: "Organization details are required" })

authRouter.post("/register", authLimiter, validateBody(registerSchema), async (req, res) => {
  const b = req.body as z.infer<typeof registerSchema>
  const portal = b.portal === "buyer" ? "buyer" : "seller"
  const org = portal === "seller"
    ? { ...b.company!, email: b.company!.officialEmail }
    : b.organization!
  // An account can only be created with a verified email: either Google proved it or the emailed code did.
  if (!b.googleToken && !b.emailToken) throw new AppError("VALIDATION_ERROR", "Verify your email with the code we sent", [{ field: "owner.email", message: "Verify your email first" }])
  const google = b.googleToken ? await consumeGoogleSignup(b.googleToken, portal) : undefined
  if (!google && b.emailToken) await consumeSignupEmailToken(b.emailToken, portal, b.owner.email)
  ok(res, await auth.register(req, res, { portal, owner: b.owner, org, address: b.address, google, emailVerified: !!b.emailToken }), undefined, 201)
})

authRouter.post("/login", authLimiter, validateBody(z.object({ email: zEmail, password: z.string().min(1).max(200), rememberDevice: z.boolean().optional(), portal: z.string().optional() })), async (req, res) => {
  const portal = requirePortal(req)
  ok(res, await auth.login(req, res, portal, req.body.email, req.body.password, !!req.body.rememberDevice))
})

authRouter.post("/2fa/verify-login", otpLimiter, validateBody(z.object({ challengeId: z.string().min(10).max(100), code: z.string().min(6).max(20), recovery: z.boolean().optional() })), async (req, res) => {
  ok(res, await auth.verifyLoginChallenge(req, res, req.body.challengeId, req.body.code, !!req.body.recovery))
})

authRouter.post("/2fa/enrol/start", otpLimiter, validateBody(z.object({ enrolmentToken: z.string().min(10).max(200) })), async (req, res) => ok(res, await auth.enrolStart(req.body.enrolmentToken)))
authRouter.post("/2fa/enrol/complete", otpLimiter, validateBody(z.object({ enrolmentToken: z.string().min(10).max(200), code: z.string().length(6) })), async (req, res) => {
  ok(res, await auth.enrolComplete(req, res, req.body.enrolmentToken, req.body.code))
})

authRouter.post("/refresh", async (req, res) => {
  const portal = requirePortal(req)
  const r = await rotateSession(req, res, portal)
  ok(res, { accessToken: r.accessToken })
})

authRouter.post("/logout", async (req, res) => {
  const portal = portalOf(req)
  const h = req.get("authorization")
  if (h?.startsWith("Bearer ")) {
    try {
      const c = verifyAccess(h.slice(7))
      await Session.updateOne({ _id: c.sid }, { $set: { revokedAt: new Date(), revokedReason: "logout" } })
      await markRevoked(c.sid)
      clearCookie(res, c.portal)
    } catch { /* already expired */ }
  }
  if (portal) clearCookie(res, portal)
  ok(res, null)
})

authRouter.post("/forgot-password", authLimiter, validateBody(z.object({ email: zEmail, portal: z.string().optional() })), async (req, res) => {
  await auth.forgotPassword(requirePortal(req), req.body.email)
  ok(res, null)
})
authRouter.post("/reset-password", authLimiter, validateBody(z.object({ token: z.string().min(10).max(200), password: zPassword })), async (req, res) => {
  await auth.resetPassword(req.body.token, req.body.password)
  ok(res, null)
})
authRouter.post("/verify-email", validateBody(z.object({ token: z.string().min(10).max(200) })), async (req, res) => {
  await auth.verifyEmail(req.body.token)
  ok(res, null)
})
authRouter.post("/accept-invite", authLimiter, validateBody(z.object({ token: z.string().min(10).max(200), name: z.string().trim().min(2).max(120), password: zPassword, phone: zPhone.optional() })), async (req, res) => {
  ok(res, await auth.acceptInvite(req, res, req.body.token, req.body.name, req.body.password, req.body.phone))
})

/* ---- authenticated ---- */
authRouter.get("/me", anyPortal, async (req, res) => {
  const c = ctxOf(req)
  const user = await User.findById(c.userId)
  if (!user) throw new AppError("UNAUTHORIZED", "Account not found")
  const organization = c.orgId && c.portal !== "admin" ? await auth.organizationDTO(c.orgId) : undefined
  ok(res, { user: await auth.userDTO(user, c.portal), ...(organization ? { organization } : {}) })
})
authRouter.post("/logout-all", anyPortal, async (req, res) => {
  const c = ctxOf(req)
  const { revokeSessions } = await import("./tokens.js")
  await revokeSessions(c.userId, { reason: "logout_all" })
  clearCookie(res, c.portal)
  ok(res, null)
})
authRouter.post("/verify-email/resend", anyPortal, otpLimiter, async (req, res) => {
  const c = ctxOf(req)
  const user = await User.findById(c.userId)
  if (user && !user.emailVerified) await auth.sendEmailVerification(user, c.portal)
  ok(res, null)
})
authRouter.post("/verify-phone/send", anyPortal, otpLimiter, async (req, res) => { await auth.sendPhoneOtp(ctxOf(req)); ok(res, null) })
authRouter.post("/verify-phone", anyPortal, otpLimiter, validateBody(z.object({ code: z.string().regex(/^\d{6}$/) })), async (req, res) => { await auth.verifyPhone(ctxOf(req), req.body.code); ok(res, null) })
authRouter.post("/2fa/setup", anyPortal, async (req, res) => ok(res, await auth.setupMfa(ctxOf(req))))
authRouter.post("/2fa/enable", anyPortal, otpLimiter, validateBody(z.object({ code: z.string().length(6) })), async (req, res) => ok(res, await auth.enableMfa(ctxOf(req), req.body.code)))
authRouter.post("/2fa/disable", anyPortal, otpLimiter, validateBody(z.object({ code: z.string().length(6), password: z.string().min(1) })), async (req, res) => { await auth.disableMfa(ctxOf(req), req.body.code, req.body.password); ok(res, null) })
// Regenerating recovery codes needs a fresh authenticator code (step-up): a stolen access token alone must not be
// able to mint codes that bypass MFA.
authRouter.post("/2fa/recovery-codes", anyPortal, requireStepUp, async (req, res) => ok(res, await auth.regenerateRecoveryCodes(ctxOf(req))))
authRouter.post("/step-up", anyPortal, otpLimiter, validateBody(z.object({ code: z.string().length(6), action: z.string().max(100).optional() })), async (req, res) => ok(res, await auth.stepUp(ctxOf(req), req.body.code)))
authRouter.post("/change-password", anyPortal, authLimiter, validateBody(z.object({ currentPassword: z.string().min(1), newPassword: zPassword })), async (req, res) => {
  await auth.changePassword(ctxOf(req), req.body.currentPassword, req.body.newPassword)
  ok(res, null)
})
authRouter.get("/sessions", anyPortal, async (req, res) => ok(res, await auth.listSessions(ctxOf(req))))
authRouter.delete("/sessions/:id", anyPortal, async (req, res) => { await auth.revokeOwnSession(ctxOf(req), req.params.id as string); ok(res, null) })
authRouter.get("/login-history", anyPortal, async (req, res) => {
  const r = await paginate(LoginEvent, req.query as Record<string, unknown>, { defaultSort: "-createdAt", sort: { createdAt: "createdAt" } }, { userId: ctxOf(req).userId })
  ok(res, r.items, r.meta)
})
