import { afterEach, describe, expect, it } from "vitest"
import { __setExchangeForTests, __setVerifierForTests } from "../src/modules/auth/google.js"
import { Session, User } from "../src/modules/identity/models.js"
import { api, emailToken, makeSeller } from "./factories.js"

const P = "/api/v1"
const PW = "Str0ng!Passw0rd"

async function registerBuyer(email: string, extra: Record<string, unknown> = {}) {
  const token = "googleToken" in extra ? undefined : await emailToken(email)
  return api().post(`${P}/auth/register`).set("X-Client-App", "buyer-portal").send({
    portal: "buyer", acceptTerms: true, emailToken: token,
    owner: { name: "Test Owner", email, phone: "9800000009", password: PW, designation: "Owner" },
    organization: { legalName: `Org ${email}`, type: "retail_pharmacy", registrationNumber: "R-1", panVatNumber: "601234599", email, phone: "9800000009" },
    address: { line1: "Main Road", country: "Nepal", province: "Bagmati", district: "Kathmandu", city: "Kathmandu" }, ...extra,
  })
}

describe("security regressions (found by the live attack pass)", () => {
  it("rejects javascript: and data: URLs that would become stored XSS in links", async () => {
    const r = await registerBuyer("xss@test.np")
    const token = r.body.data.accessToken
    for (const website of ["javascript:alert(1)", "data:text/html,<script>alert(1)</script>", "vbscript:x"]) {
      const res = await api().patch(`${P}/buyer/organization`).set("Authorization", `Bearer ${token}`).send({ website })
      expect(res.status).toBe(422)
    }
    expect((await api().patch(`${P}/buyer/organization`).set("Authorization", `Bearer ${token}`).send({ website: "https://pharmacy.example.np" })).status).toBe(200)
  })

  it("blocks SSRF webhook targets, including encoded loopback/metadata addresses", async () => {
    const s = await makeSeller()
    for (const url of ["https://127.1/x", "https://0x7f000001/x", "https://2130706433/x", "https://[::ffff:127.0.0.1]/x", "https://0.0.0.0/x", "https://169.254.169.254/latest", "https://[::1]/x", "https://10.1.2.3/x", "https://localhost./x", "http://example.com/x", "https://user:pass@example.com/x"]) {
      const res = await api().post(`${P}/organization/webhooks`).set("Authorization", s.owner.auth).send({ url, events: ["order.created"] })
      expect(res.status, url).toBe(422)
    }
  })

  it("lockouts are per IP+account: failures do not lock the account itself (no lockout DoS)", async () => {
    await registerBuyer("victim@test.np")
    for (let i = 0; i < 5; i++) await api().post(`${P}/auth/login`).set("X-Client-App", "buyer-portal").send({ email: "victim@test.np", password: "wrong-password!" })
    // Same IP is now throttled…
    const blocked = await api().post(`${P}/auth/login`).set("X-Client-App", "buyer-portal").send({ email: "victim@test.np", password: PW })
    expect(blocked.status).toBe(429)
    // …but the account itself is not locked for everyone.
    const u = await User.findOne({ email: "victim@test.np" }).select("+lockedUntil")
    expect(u?.lockedUntil ?? null).toBeNull()
    // Unknown emails are throttled identically (no enumeration through lockouts).
    for (let i = 0; i < 5; i++) await api().post(`${P}/auth/login`).set("X-Client-App", "buyer-portal").send({ email: "ghost@test.np", password: "x" })
    expect((await api().post(`${P}/auth/login`).set("X-Client-App", "buyer-portal").send({ email: "ghost@test.np", password: "x" })).status).toBe(429)
  })

  it("ignores spoofed X-Forwarded-For (no proxy is trusted by default)", async () => {
    const r = await api().get(`${P}/marketplace/categories`).set("X-Forwarded-For", "8.8.8.8")
    expect(r.status).toBe(200)
    const { createApp } = await import("../src/app.js")
    expect(createApp().get("trust proxy")).toBe(0)
  })
})

describe("Google sign-in", () => {
  afterEach(() => { __setExchangeForTests(async () => { throw new Error("not stubbed") }) })
  const identity = (sub: string, email: string) => {
    __setExchangeForTests(async () => "id-token")
    __setVerifierForTests(async () => ({ sub, email, name: "Google User" }))
  }
  async function start(portal = "buyer", next = "/account/orders") {
    const { env } = await import("../src/config/env.js")
    env.GOOGLE_CLIENT_ID = "test-client.apps.googleusercontent.com"
    env.GOOGLE_CLIENT_SECRET = "test-secret"
    const r = await api().get(`${P}/auth/google/start`).query({ portal, next })
    expect(r.status).toBe(303)
    const loc = new URL(r.headers.location)
    expect(loc.origin).toBe("https://accounts.google.com")
    expect(loc.searchParams.get("code_challenge_method")).toBe("S256")
    expect(loc.searchParams.get("nonce")).toBeTruthy()
    const cookie = (r.headers["set-cookie"] as unknown as string[]).find((c) => c.startsWith("kmp_oauth_state="))!
    expect(cookie).toMatch(/HttpOnly/i)
    return { state: loc.searchParams.get("state")!, cookie: cookie.split(";")[0] }
  }

  it("is not offered on the admin portal", async () => {
    expect((await api().get(`${P}/auth/google/start`).query({ portal: "admin" })).status).toBe(400)
  })

  it("rejects callbacks that did not start in this browser (login CSRF) and replayed states", async () => {
    identity("sub-1", "csrf@test.np")
    const { state } = await start()
    const noCookie = await api().get(`${P}/auth/google/callback`).query({ state, code: "abc" })
    expect(noCookie.headers.location).toContain("error=google_state")
    const s2 = await start()
    const ok = await api().get(`${P}/auth/google/callback`).set("Cookie", s2.cookie).query({ state: s2.state, code: "abc" })
    expect(ok.headers.location).not.toContain("error=")
    const replay = await api().get(`${P}/auth/google/callback`).set("Cookie", s2.cookie).query({ state: s2.state, code: "abc" })
    expect(replay.headers.location).toContain("error=google_state")
  })

  it("new users are sent to registration with a single-use token, then register without a password", async () => {
    identity("sub-new", "newbie@test.np")
    const { state, cookie } = await start()
    const cb = await api().get(`${P}/auth/google/callback`).set("Cookie", cookie).query({ state, code: "abc" })
    const loc = new URL(cb.headers.location)
    expect(loc.pathname).toBe("/register")
    const token = loc.searchParams.get("google")!
    expect(loc.searchParams.get("email")).toBe("newbie@test.np")
    const reg = await api().post(`${P}/auth/register`).set("X-Client-App", "buyer-portal").send({
      portal: "buyer", acceptTerms: true, googleToken: token,
      owner: { name: "New Bie", email: "newbie@test.np", phone: "9800000001", designation: "Owner" },
      organization: { legalName: "Newbie Pharmacy", type: "retail_pharmacy", registrationNumber: "R-9", panVatNumber: "601234588", email: "newbie@test.np", phone: "9800000001" },
      address: { line1: "Main Road", country: "Nepal", province: "Bagmati", district: "Kathmandu", city: "Kathmandu" },
    })
    expect(reg.status).toBe(201)
    const u = await User.findOne({ email: "newbie@test.np" }).select("+googleSub")
    expect(u?.googleSub).toBe("sub-new")
    expect(u?.emailVerified).toBe(true)
    // The token is single-use.
    const again = await api().post(`${P}/auth/register`).set("X-Client-App", "buyer-portal").send({ portal: "buyer", acceptTerms: true, googleToken: token, owner: { name: "X Y", email: "newbie2@test.np", phone: "9800000001", designation: "Owner" }, organization: { legalName: "Other", type: "retail_pharmacy", registrationNumber: "R-8", panVatNumber: "601234577", email: "x@test.np", phone: "9800000001" }, address: { line1: "Main Road", country: "Nepal", province: "Bagmati", district: "Kathmandu", city: "Kathmandu" } })
    expect(again.status).toBe(401)
  })

  it("a token cannot register a different email than Google verified", async () => {
    identity("sub-x", "real@test.np")
    const { state, cookie } = await start()
    const token = new URL((await api().get(`${P}/auth/google/callback`).set("Cookie", cookie).query({ state, code: "abc" })).headers.location).searchParams.get("google")!
    const reg = await registerBuyer("attacker@test.np", { googleToken: token })
    expect(reg.status).toBe(422)
  })

  it("linking to an account with an UNVERIFIED email voids the old password and sessions (pre-hijack defence)", async () => {
    // Sign-up now requires an emailed code, so this can only be a LEGACY account created before that rule.
    const pre = await registerBuyer("prehijack@test.np")
    expect(pre.status).toBe(201)
    await User.updateOne({ email: "prehijack@test.np" }, { emailVerified: false })
    identity("sub-victim", "prehijack@test.np")
    const { state, cookie } = await start()
    const cb = await api().get(`${P}/auth/google/callback`).set("Cookie", cookie).query({ state, code: "abc" })
    expect(cb.headers.location).toBe("http://localhost:3001/account/orders")
    expect((cb.headers["set-cookie"] as unknown as string[]).some((c) => c.startsWith("kmp_buyer_rt="))).toBe(true)
    // Attacker's password no longer works; attacker's earlier session is revoked.
    const attacker = await api().post(`${P}/auth/login`).set("X-Client-App", "buyer-portal").send({ email: "prehijack@test.np", password: PW })
    expect(attacker.status).toBe(401)
    const preSid = JSON.parse(Buffer.from(pre.body.data.accessToken.split(".")[1], "base64url").toString()).sid
    expect((await Session.findById(preSid))?.revokedAt).toBeTruthy()
  })

  it("MFA is still required after Google for accounts that enabled it", async () => {
    const s = await makeSeller()
    await User.updateOne({ _id: s.owner.user._id }, { emailVerified: true, "mfa.enabled": true, "mfa.secretEnc": "x" })
    identity("sub-mfa", s.owner.user.email)
    const { state, cookie } = await start("seller", "/orders")
    const cb = await api().get(`${P}/auth/google/callback`).set("Cookie", cookie).query({ state, code: "abc" })
    expect(cb.headers.location).toMatch(/^http:\/\/localhost:3000\/login\?mfa=/)
    expect((cb.headers["set-cookie"] as unknown as string[] | undefined)?.some((c) => c.startsWith("kmp_seller_rt=")) ?? false).toBe(false)
  })

  it("open redirects through `next` are neutralised", async () => {
    identity("sub-redir", "redir@test.np")
    await registerBuyer("redir@test.np")
    await User.updateOne({ email: "redir@test.np" }, { emailVerified: true })
    const { state, cookie } = await start("buyer", "//evil.example/steal")
    const cb = await api().get(`${P}/auth/google/callback`).set("Cookie", cookie).query({ state, code: "abc" })
    expect(cb.headers.location).toBe("http://localhost:3001/account")
  })
})

