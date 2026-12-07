import argon2 from "argon2"
import crypto from "node:crypto"
import mongoose from "mongoose"
import type { Request, Response } from "express"
import { env } from "../../config/env.js"
import { randomToken, sha256 } from "../../lib/crypto.js"
import { AppError } from "../../lib/errors.js"
import { withTransaction } from "../../lib/mongo.js"
import { redis } from "../../lib/redis.js"
import { enqueue } from "../../jobs/queues.js"
import { invalidatePrincipal } from "../../middleware/auth.js"
import type { Ctx } from "../../middleware/context.js"
import { appendAudit } from "../audit/audit.model.js"
import { fileRefs } from "../files/files.service.js"
import { License, Member, OneTimeToken, Organization, Session, User, type UserDoc } from "../identity/models.js"
import { OWNER_ROLE, PERMISSIONS_BY_PORTAL, ROLE_PRESETS, type Portal } from "../identity/permissions.js"
import { consumeRecoveryCode, createSecret, generateRecoveryCodes, verifyTotp } from "./mfa.js"
import { LoginEvent } from "./login-event.model.js"
import { logger } from "../../lib/logger.js"
import { revokeSessions, startSession } from "./tokens.js"

const hash = (pw: string) => argon2.hash(pw, { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 })
const LOCK_MINUTES = 15
const appUrl = (p: Portal) => (p === "seller" ? env.COMPANY_APP_URL : p === "buyer" ? env.BUYER_APP_URL : env.ADMIN_APP_URL)

/* ------------------------------- DTOs ------------------------------- */

export async function userDTO(user: UserDoc | Record<string, unknown>, portal: Portal) {
  const u = user as unknown as { _id: unknown; name: string; email: string; phone?: string; avatarUrl?: string; emailVerified: boolean; phoneVerified: boolean; mfa?: { enabled?: boolean }; status: string; lastLoginAt?: Date; lastLoginIp?: string; createdAt?: Date; googleSub?: string }
  const member = await Member.findOne({ userId: u._id }).lean()
  const role = member?.role ?? "none"
  const permissions = role === OWNER_ROLE[portal] ? [...PERMISSIONS_BY_PORTAL[portal]] : member?.permissions ?? []
  return {
    id: String(u._id), name: u.name, email: u.email, phone: u.phone, avatarUrl: u.avatarUrl, role, roleId: member?.roleId ? String(member.roleId) : undefined, permissions,
    branchIds: (member?.branchIds ?? []).map(String), warehouseIds: (member?.warehouseIds ?? []).map(String),
    emailVerified: u.emailVerified, phoneVerified: u.phoneVerified, twoFactorEnabled: !!u.mfa?.enabled, googleLinked: !!u.googleSub, status: u.status,
    lastLoginAt: u.lastLoginAt, lastLoginIp: u.lastLoginIp, createdAt: u.createdAt,
  }
}

export async function organizationDTO(orgId: string) {
  const org = await Organization.findById(orgId)
  if (!org) return null
  const licenses = await License.find({ orgId, status: { $ne: "withdrawn" } }).sort({ createdAt: -1 }).lean()
  const files = await fileRefs([org.logoFileId, ...licenses.map((l) => l.fileId)])
  const o = org.toJSON() as Record<string, unknown>
  const pick = <T,>(v: T) => v
  return {
    ...o,
    officialEmail: org.email,
    logo: org.logoFileId ? files.get(String(org.logoFileId)) : undefined,
    eligibility: effectiveEligibility(org),
    licenses: licenses.map((l) => pick({ ...l, id: String(l._id), _id: undefined, file: files.get(String(l.fileId)) })),
  }
}

/** License-derived eligibility narrowed by admin overrides (overrides can never widen). */
export function effectiveEligibility(org: { eligibility?: unknown; eligibilityOverrides?: unknown }) {
  const base = (org.eligibility ?? {}) as Record<string, boolean>
  const ov = (org.eligibilityOverrides ?? {}) as Record<string, boolean>
  const keys = ["otc", "prescription", "controlled", "narcotic", "wholesaleResale"]
  return Object.fromEntries(keys.map((k) => [k, !!base[k] && ov[k] !== false]))
}

export async function sessionPayload(res: Response, req: Request, user: UserDoc, portal: Portal, remember = true) {
  const { accessToken } = await startSession(res, req, String(user._id), portal, remember)
  user.lastLoginAt = new Date()
  user.lastLoginIp = req.ip
  user.failedLogins = 0
  user.lockedUntil = undefined
  await user.save()
  const member = await Member.findOne({ userId: user._id }).lean()
  const organization = portal !== "admin" && member?.orgId ? await organizationDTO(String(member.orgId)) : undefined
  return { accessToken, user: await userDTO(user, portal), ...(organization ? { organization } : {}) }
}

export async function recordLogin(req: Request, email: string, success: boolean, opts: { userId?: string; portal: Portal; reason?: string; mfa?: boolean }) {
  await LoginEvent.create({ userId: opts.userId, email, portal: opts.portal, success, reason: opts.reason, ip: req.ip, userAgent: req.get("user-agent")?.slice(0, 300), mfa: !!opts.mfa })
}

/* ------------------------------- Registration ------------------------------- */

export interface RegisterInput {
  portal: "seller" | "buyer"
  owner: { name: string; email: string; phone: string; password?: string; designation: string }
  /** Verified Google identity from a sign-up token (replaces the password). */
  google?: { sub: string; email: string; name?: string }
  /** Email already confirmed with a one-time code during sign-up. */
  emailVerified?: boolean
  org: { legalName: string; type: string; registrationNumber: string; panVatNumber: string; email: string; phone: string; website?: string }
  address: { line1: string; line2?: string; country: string; province: string; district: string; city: string; postalCode?: string }
}

export async function register(req: Request, res: Response, input: RegisterInput) {
  const exists = await User.exists({ kind: input.portal, email: input.owner.email.toLowerCase() })
  if (exists) throw new AppError("CONFLICT", "An account with this email already exists", [{ field: "owner.email", message: "Already registered" }])
  if (input.google && input.google.email !== input.owner.email.toLowerCase()) throw new AppError("VALIDATION_ERROR", "Email must match your Google account", [{ field: "owner.email", message: "Must match Google account" }])
  if (!input.google && !input.owner.password) throw new AppError("VALIDATION_ERROR", "Choose a password", [{ field: "owner.password", message: "Required" }])
  // Google accounts get an unusable random password; they can set one later via "Forgot password".
  const passwordHash = await hash(input.owner.password ?? randomToken(32))
  const { user } = await withTransaction(async (session) => {
    const [org] = await Organization.create([{
      kind: input.portal, type: input.org.type, legalName: input.org.legalName, registrationNumber: input.org.registrationNumber,
      panVatNumber: input.org.panVatNumber, email: input.org.email, phone: input.org.phone, website: input.org.website, address: input.address,
      contactPerson: { name: input.owner.name, designation: input.owner.designation, email: input.owner.email, phone: input.owner.phone }, status: "pending",
      slug: `${input.org.legalName.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 60)}-${randomToken(3).toLowerCase()}`,
    }], { session })
    const [user] = await User.create([{ kind: input.portal, name: input.owner.name, email: input.owner.email, phone: input.owner.phone, passwordHash, ...(input.google ? { googleSub: input.google.sub, emailVerified: true } : {}), ...(input.emailVerified ? { emailVerified: true } : {}) }], { session })
    await Member.create([{ orgId: org._id, userId: user._id, portal: input.portal, role: "owner", permissions: [...ROLE_PRESETS[input.portal].owner] }], { session })
    await appendAudit({ actor: { id: String(user._id), name: user.name, type: input.portal }, action: "organization.registered", entity: { type: "organization", id: String(org._id), label: org.legalName }, ip: req.ip }, session)
    return { user, org }
  })
  if (!input.google && !input.emailVerified) await sendEmailVerification(user, input.portal)
  return sessionPayload(res, req, user as UserDoc, input.portal)
}

/* ------------------------------- Login ------------------------------- */

/* ------------------------------- Brute-force protection -------------------------------
 * Lockouts are keyed by (IP, email) so an attacker cannot lock a real user out from elsewhere (lockout DoS).
 * A much higher account-wide threshold still stops distributed credential stuffing. Unknown emails go through the
 * same counters and messages, so lockouts do not reveal which accounts exist.
 */
const IP_LIMIT = 5, ACCT_LIMIT = 50, LOCK_SEC = LOCK_MINUTES * 60, ACCT_WINDOW_SEC = 3600, MFA_LIMIT = 10
const lkIp = (portal: string, email: string, ip?: string) => `lf:ip:${portal}:${sha256(`${ip}|${email}`)}`
const lkAcct = (portal: string, email: string) => `lf:acct:${portal}:${sha256(email)}`
const tooMany = () => new AppError("RATE_LIMITED", `Too many attempts. Try again in ${LOCK_MINUTES} minutes or reset your password.`)

async function assertNotThrottled(portal: string, email: string, ip?: string) {
  const [a, b] = await Promise.all([redis.get(lkIp(portal, email, ip)), redis.get(lkAcct(portal, email))])
  if (Number(a ?? 0) >= IP_LIMIT || Number(b ?? 0) >= ACCT_LIMIT) throw tooMany()
}
async function recordFailure(portal: string, email: string, ip?: string) {
  const k1 = lkIp(portal, email, ip), k2 = lkAcct(portal, email)
  const [n1, n2] = await Promise.all([redis.incr(k1), redis.incr(k2)])
  if (n1 === 1) await redis.expire(k1, LOCK_SEC)
  if (n2 === 1) await redis.expire(k2, ACCT_WINDOW_SEC)
}
const clearFailures = (portal: string, email: string, ip?: string) => redis.del(lkIp(portal, email, ip))

export async function login(req: Request, res: Response, portal: Portal, email: string, password: string, remember = false) {
  const em = email.toLowerCase()
  await assertNotThrottled(portal, em, req.ip)
  const user = await User.findOne({ kind: portal, email: em }).select("+passwordHash +failedLogins +lockedUntil +mfa.secretEnc")
  // Constant-ish work for unknown accounts to reduce user enumeration via timing.
  if (!user) {
    await argon2.verify("$argon2id$v=19$m=19456,t=2,p=1$c29tZXNhbHQ$Z0r7KZJ4X8mCq7W0bKdlKzc0Y3k8Jm0R2sS7zN0f6uE", password).catch(() => false)
    await recordFailure(portal, em, req.ip)
    await recordLogin(req, email, false, { portal, reason: "unknown_account" })
    throw new AppError("UNAUTHORIZED", "Incorrect email or password")
  }
  // Legacy account-wide locks (pre-upgrade) are honoured until they expire.
  if (user.lockedUntil && user.lockedUntil > new Date()) {
    await recordLogin(req, email, false, { userId: String(user._id), portal, reason: "locked" })
    throw tooMany()
  }
  const valid = user.passwordHash ? await argon2.verify(user.passwordHash, password).catch(() => false) : false
  if (!valid) {
    await recordFailure(portal, em, req.ip)
    await recordLogin(req, email, false, { userId: String(user._id), portal, reason: "bad_password" })
    throw new AppError("UNAUTHORIZED", "Incorrect email or password")
  }
  await clearFailures(portal, em, req.ip)
  if (user.status === "suspended" || user.status === "disabled") {
    await recordLogin(req, email, false, { userId: String(user._id), portal, reason: "suspended" })
    throw new AppError(portal === "admin" ? "ADMIN_SUSPENDED" : "FORBIDDEN", "This account is disabled")
  }
  if (user.mfa?.enabled) {
    if (Number((await redis.get(`mfa:fail:${user._id}`)) ?? 0) >= MFA_LIMIT) throw tooMany()
    const challengeId = randomToken(16)
    await redis.set(`mfa:challenge:${challengeId}`, JSON.stringify({ userId: String(user._id), portal, remember, attempts: 0 }), "EX", 300)
    return { twoFactorRequired: true as const, challengeId, method: "totp" as const }
  }
  if (portal === "admin") {
    // Administrators must enrol MFA before any session is issued.
    const token = randomToken()
    await OneTimeToken.create({ kind: "mfa_enrolment", userId: user._id, tokenHash: sha256(token), expiresAt: new Date(Date.now() + 15 * 60_000) })
    return { enrolmentRequired: true as const, enrolmentToken: token }
  }
  await recordLogin(req, email, true, { userId: String(user._id), portal })
  return sessionPayload(res, req, user as unknown as UserDoc, portal, remember)
}

export async function verifyLoginChallenge(req: Request, res: Response, challengeId: string, code: string, recovery = false) {
  const key = `mfa:challenge:${challengeId}`
  const raw = await redis.get(key)
  if (!raw) throw new AppError("UNAUTHORIZED", "Verification expired. Sign in again.")
  const ch = JSON.parse(raw) as { userId: string; portal: Portal; remember: boolean; attempts: number }
  const user = await User.findById(ch.userId).select("+mfa.secretEnc +mfa.recoveryCodeHashes")
  if (!user?.mfa?.secretEnc) throw new AppError("UNAUTHORIZED", "Verification failed")
  // Budget of MFA failures per user across ALL challenges: new logins cannot reset it (stops TOTP brute force).
  const failKey = `mfa:fail:${user._id}`
  if (Number((await redis.get(failKey)) ?? 0) >= MFA_LIMIT) { await redis.del(key); throw tooMany() }
  let ok = false
  if (recovery) {
    const remaining = await consumeRecoveryCode(user.mfa.recoveryCodeHashes ?? [], code)
    if (remaining) {
      user.mfa.recoveryCodeHashes = remaining
      ok = true
    }
  } else ok = await verifyTotp(user.mfa.secretEnc, code, String(user._id))
  if (!ok) {
    if ((await redis.incr(failKey)) === 1) await redis.expire(failKey, ACCT_WINDOW_SEC)
    ch.attempts++
    if (ch.attempts >= 5) await redis.del(key)
    else await redis.set(key, JSON.stringify(ch), "KEEPTTL")
    await recordLogin(req, user.email, false, { userId: ch.userId, portal: ch.portal, reason: "bad_mfa", mfa: true })
    throw new AppError("UNAUTHORIZED", "Invalid verification code")
  }
  await redis.del(key)
  await redis.del(failKey)
  await recordLogin(req, user.email, true, { userId: ch.userId, portal: ch.portal, mfa: true })
  return sessionPayload(res, req, user as unknown as UserDoc, ch.portal, ch.remember)
}

/* ------------------------------- MFA enrolment & management ------------------------------- */

async function consumeOneTime(kind: string, token: string, peek = false) {
  const t = await OneTimeToken.findOne({ kind, tokenHash: sha256(token), usedAt: null, expiresAt: { $gt: new Date() } })
  if (!t) throw new AppError("UNAUTHORIZED", "This link is invalid or has expired")
  if (!peek) {
    t.usedAt = new Date()
    await t.save()
  }
  return t
}

export async function enrolStart(enrolmentToken: string) {
  const t = await consumeOneTime("mfa_enrolment", enrolmentToken, true)
  const user = await User.findById(t.userId)
  if (!user) throw new AppError("UNAUTHORIZED", "Account not found")
  const s = await createSecret(user.email)
  user.set("mfa.pendingSecretEnc", s.secretEnc)
  await user.save()
  return { qrCodeDataUrl: s.qrCodeDataUrl, secret: s.secret }
}

export async function enrolComplete(req: Request, res: Response, enrolmentToken: string, code: string) {
  const t = await consumeOneTime("mfa_enrolment", enrolmentToken, true)
  const user = await User.findById(t.userId).select("+mfa.pendingSecretEnc")
  if (!user?.mfa?.pendingSecretEnc) throw new AppError("BAD_REQUEST", "Start enrolment first")
  if (!(await verifyTotp(user.mfa.pendingSecretEnc, code, String(user._id)))) throw new AppError("UNAUTHORIZED", "Invalid verification code")
  const rc = await generateRecoveryCodes()
  user.set({ "mfa.enabled": true, "mfa.secretEnc": user.mfa.pendingSecretEnc, "mfa.pendingSecretEnc": undefined, "mfa.recoveryCodeHashes": rc.hashes })
  await user.save()
  await consumeOneTime("mfa_enrolment", enrolmentToken)
  await invalidatePrincipal(String(user._id))
  await appendAudit({ actor: { id: String(user._id), name: user.name, type: user.kind as Portal }, action: "mfa.enrolled", entity: { type: "user", id: String(user._id), label: user.email }, ip: req.ip })
  const payload = await sessionPayload(res, req, user as unknown as UserDoc, user.kind as Portal)
  return { ...payload, recoveryCodes: rc.codes }
}

export async function setupMfa(ctx: Ctx) {
  const user = await User.findById(ctx.userId)
  if (!user) throw new AppError("NOT_FOUND", "User not found")
  const s = await createSecret(user.email)
  user.set("mfa.pendingSecretEnc", s.secretEnc)
  await user.save()
  return { qrCodeDataUrl: s.qrCodeDataUrl, secret: s.secret }
}

export async function enableMfa(ctx: Ctx, code: string) {
  const user = await User.findById(ctx.userId).select("+mfa.pendingSecretEnc")
  if (!user?.mfa?.pendingSecretEnc) throw new AppError("BAD_REQUEST", "Start setup first")
  if (!(await verifyTotp(user.mfa.pendingSecretEnc, code, ctx.userId))) throw new AppError("UNAUTHORIZED", "Invalid verification code")
  const rc = await generateRecoveryCodes()
  user.set({ "mfa.enabled": true, "mfa.secretEnc": user.mfa.pendingSecretEnc, "mfa.pendingSecretEnc": undefined, "mfa.recoveryCodeHashes": rc.hashes })
  await user.save()
  await invalidatePrincipal(ctx.userId)
  await appendAudit({ actor: { id: ctx.userId, name: ctx.name, type: ctx.portal, orgId: ctx.orgId }, action: "mfa.enabled", entity: { type: "user", id: ctx.userId }, ip: ctx.ip })
  return { recoveryCodes: rc.codes }
}

export async function disableMfa(ctx: Ctx, code: string, password: string) {
  if (ctx.portal === "admin") throw new AppError("FORBIDDEN", "Two-factor authentication is mandatory for administrators")
  const user = await User.findById(ctx.userId).select("+passwordHash +mfa.secretEnc")
  if (!user?.mfa?.secretEnc) throw new AppError("BAD_REQUEST", "Two-factor is not enabled")
  await assertMfaBudget(ctx.userId)
  if (!(await argon2.verify(user.passwordHash, password))) { await mfaFailure(ctx.userId); throw new AppError("UNAUTHORIZED", "Incorrect password") }
  if (!(await verifyTotp(user.mfa.secretEnc, code, ctx.userId))) { await mfaFailure(ctx.userId); throw new AppError("UNAUTHORIZED", "Invalid verification code") }
  user.set({ "mfa.enabled": false, "mfa.secretEnc": undefined, "mfa.recoveryCodeHashes": [] })
  await user.save()
  await invalidatePrincipal(ctx.userId)
  await appendAudit({ actor: { id: ctx.userId, name: ctx.name, type: ctx.portal, orgId: ctx.orgId }, action: "mfa.disabled", entity: { type: "user", id: ctx.userId }, ip: ctx.ip })
}

export async function regenerateRecoveryCodes(ctx: Ctx) {
  const rc = await generateRecoveryCodes()
  await User.updateOne({ _id: ctx.userId }, { $set: { "mfa.recoveryCodeHashes": rc.hashes } })
  return { recoveryCodes: rc.codes }
}

/**
 * Per-user budget of wrong MFA codes, shared by login, step-up and MFA changes (10 per hour). Per-IP limits alone
 * would let someone holding a stolen access token guess codes by rotating IP addresses.
 */
async function assertMfaBudget(userId: string) {
  if (Number((await redis.get(`mfa:fail:${userId}`)) ?? 0) >= MFA_LIMIT) throw tooMany()
}
async function mfaFailure(userId: string) {
  if ((await redis.incr(`mfa:fail:${userId}`)) === 1) await redis.expire(`mfa:fail:${userId}`, ACCT_WINDOW_SEC)
}

/** Step-up: fresh TOTP for sensitive actions → short-lived token bound to this session. */
export async function stepUp(ctx: Ctx, code: string) {
  const user = await User.findById(ctx.userId).select("+mfa.secretEnc")
  if (!user?.mfa?.secretEnc) throw new AppError("MFA_ENROLMENT_REQUIRED", "Enable two-factor authentication first")
  await assertMfaBudget(ctx.userId)
  if (!(await verifyTotp(user.mfa.secretEnc, code, ctx.userId))) { await mfaFailure(ctx.userId); throw new AppError("STEP_UP_INVALID", "Invalid verification code") }
  const { signStepUp } = await import("./tokens.js")
  return { stepUpToken: signStepUp(ctx.userId, ctx.sessionId), expiresAt: new Date(Date.now() + env.STEP_UP_TTL_SECONDS * 1000).toISOString() }
}

/* ------------------------------- Email / phone verification ------------------------------- */

export async function sendEmailVerification(user: { _id: unknown; email: string; name: string }, portal: Portal) {
  const token = randomToken()
  await OneTimeToken.create({ kind: "email_verify", userId: user._id, tokenHash: sha256(token), expiresAt: new Date(Date.now() + 48 * 3600e3) })
  await enqueue("email", "send", { to: user.email, subject: "Verify your email address", text: `Hello ${user.name},\n\nVerify your email: ${appUrl(portal)}/verify-email?token=${token}\n\nThis link expires in 48 hours.` })
}

export async function verifyEmail(token: string) {
  const t = await consumeOneTime("email_verify", token)
  await User.updateOne({ _id: t.userId }, { $set: { emailVerified: true } })
  await invalidatePrincipal(String(t.userId))
}

export async function sendPhoneOtp(ctx: Ctx) {
  const user = await User.findById(ctx.userId)
  if (!user?.phone) throw new AppError("BAD_REQUEST", "Add a phone number first")
  const code = String(crypto.randomInt(100000, 1_000_000))
  await OneTimeToken.deleteMany({ kind: "phone_otp", userId: user._id })
  await OneTimeToken.create({ kind: "phone_otp", userId: user._id, tokenHash: sha256(`${user._id}:${code}`), expiresAt: new Date(Date.now() + 10 * 60_000) })
  await enqueue("sms", "send", { to: user.phone, text: `Your KM Pharma verification code is ${code}. It expires in 10 minutes.` })
}

export async function verifyPhone(ctx: Ctx, code: string) {
  const t = await OneTimeToken.findOne({ kind: "phone_otp", userId: ctx.userId, usedAt: null, expiresAt: { $gt: new Date() } })
  if (!t || t.attempts >= 5) throw new AppError("UNAUTHORIZED", "Code expired. Request a new one.")
  if (t.tokenHash !== sha256(`${ctx.userId}:${code}`)) {
    t.attempts++
    await t.save()
    throw new AppError("UNAUTHORIZED", "Incorrect code")
  }
  t.usedAt = new Date()
  await t.save()
  await User.updateOne({ _id: ctx.userId }, { $set: { phoneVerified: true } })
  await invalidatePrincipal(ctx.userId)
}

/* ------------------------------- Passwords ------------------------------- */

/** Always responds the same way to avoid account enumeration. */
export async function forgotPassword(portal: Portal, email: string) {
  // Do the work in the background so the response takes the same time whether or not the account exists.
  void sendPasswordReset(portal, email).catch((e) => logger.warn({ err: e }, "password reset email failed"))
}

async function sendPasswordReset(portal: Portal, email: string) {
  const user = await User.findOne({ kind: portal, email: email.toLowerCase() })
  if (!user) return
  const token = randomToken()
  await OneTimeToken.create({ kind: "password_reset", userId: user._id, tokenHash: sha256(token), expiresAt: new Date(Date.now() + 30 * 60_000) })
  await enqueue("email", "send", { to: user.email, subject: "Reset your password", text: `Reset your password: ${appUrl(portal)}/reset-password?token=${token}\n\nIf you did not request this, ignore this email. The link expires in 30 minutes.` })
}

export async function resetPassword(token: string, password: string) {
  const t = await consumeOneTime("password_reset", token)
  await User.updateOne({ _id: t.userId }, { $set: { passwordHash: await hash(password), passwordChangedAt: new Date(), failedLogins: 0 }, $unset: { lockedUntil: 1 } })
  // Any other reset links that were requested are void now.
  await OneTimeToken.deleteMany({ kind: "password_reset", userId: t.userId })
  await revokeSessions(String(t.userId), { reason: "password_reset" })
}

export async function changePassword(ctx: Ctx, current: string, next: string) {
  const user = await User.findById(ctx.userId).select("+passwordHash")
  if (!user || !(await argon2.verify(user.passwordHash, current))) throw new AppError("VALIDATION_ERROR", "Current password is incorrect", [{ field: "currentPassword", message: "Incorrect password" }])
  user.passwordHash = await hash(next)
  user.passwordChangedAt = new Date()
  await user.save()
  await revokeSessions(ctx.userId, { except: ctx.sessionId, reason: "password_changed" })
  await appendAudit({ actor: { id: ctx.userId, name: ctx.name, type: ctx.portal, orgId: ctx.orgId }, action: "password.changed", entity: { type: "user", id: ctx.userId }, ip: ctx.ip })
}

/* ------------------------------- Invitations ------------------------------- */

export async function createInvite(params: { portal: Portal; orgId?: string; email: string; name: string; role: string; roleId?: string; permissions: string[]; branchIds?: string[]; warehouseIds?: string[]; invitedBy: string }) {
  const exists = await User.findOne({ kind: params.portal, email: params.email.toLowerCase() })
  if (exists) throw new AppError("CONFLICT", "A user with this email already exists", [{ field: "email", message: "Already registered" }])
  const token = randomToken()
  const user = await withTransaction(async (session) => {
    const [user] = await User.create([{ kind: params.portal, name: params.name, email: params.email, passwordHash: await hash(randomToken()), status: "invited" }], { session })
    await Member.create([{ orgId: params.orgId, userId: user._id, portal: params.portal, role: params.role, roleId: params.roleId, permissions: params.permissions, branchIds: params.branchIds, warehouseIds: params.warehouseIds, invitedBy: params.invitedBy }], { session })
    await OneTimeToken.create([{ kind: "invite", userId: user._id, tokenHash: sha256(token), expiresAt: new Date(Date.now() + 7 * 864e5) }], { session })
    return user
  })
  await enqueue("email", "send", { to: params.email, subject: "You've been invited to KM Pharma", text: `Hello ${params.name},\n\nAccept your invitation: ${appUrl(params.portal)}/accept-invite?token=${token}\n\nThe link expires in 7 days.` })
  return user
}

export async function resendInvite(userId: string) {
  const user = await User.findById(userId)
  if (!user || user.status !== "invited") throw new AppError("INVALID_STATE", "Invitation already accepted")
  await OneTimeToken.deleteMany({ kind: "invite", userId })
  const token = randomToken()
  await OneTimeToken.create({ kind: "invite", userId, tokenHash: sha256(token), expiresAt: new Date(Date.now() + 7 * 864e5) })
  await enqueue("email", "send", { to: user.email, subject: "Your KM Pharma invitation", text: `Accept your invitation: ${appUrl(user.kind as Portal)}/accept-invite?token=${token}` })
}

export async function acceptInvite(req: Request, res: Response, token: string, name: string, password: string, phone?: string) {
  const t = await consumeOneTime("invite", token)
  const user = await User.findById(t.userId)
  if (!user || user.status !== "invited") throw new AppError("INVALID_STATE", "Invitation is no longer valid")
  user.set({ name, phone: phone ?? user.phone, passwordHash: await hash(password), status: "active", emailVerified: true })
  await user.save()
  await invalidatePrincipal(String(user._id))
  if (user.kind === "admin") {
    const et = randomToken()
    await OneTimeToken.create({ kind: "mfa_enrolment", userId: user._id, tokenHash: sha256(et), expiresAt: new Date(Date.now() + 30 * 60_000) })
    return { enrolmentToken: et }
  }
  return sessionPayload(res, req, user as unknown as UserDoc, user.kind as Portal)
}

/* ------------------------------- Sessions ------------------------------- */

export async function listSessions(ctx: Ctx) {
  const sessions = await Session.find({ userId: ctx.userId, revokedAt: null, expiresAt: { $gt: new Date() } }).sort({ lastActiveAt: -1 }).lean()
  return sessions.map((s) => ({ id: String(s._id), device: s.device, ip: s.ip, current: String(s._id) === ctx.sessionId, lastActiveAt: s.lastActiveAt, createdAt: (s as { createdAt?: Date }).createdAt }))
}

export async function revokeOwnSession(ctx: Ctx, sessionId: string) {
  if (!mongoose.isValidObjectId(sessionId)) throw new AppError("NOT_FOUND", "Session not found")
  const s = await Session.findOne({ _id: sessionId, userId: ctx.userId })
  if (!s) throw new AppError("NOT_FOUND", "Session not found")
  s.revokedAt = new Date()
  s.revokedReason = "user_revoked"
  await s.save()
  const { markRevoked } = await import("./tokens.js")
  await markRevoked(sessionId)
}
