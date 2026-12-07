import { describe, expect, it } from "vitest"
import { __otpOutbox } from "../src/modules/auth/email-otp.js"
import { User } from "../src/modules/identity/models.js"
import { api, emailToken, makeSeller } from "./factories.js"

const P = "/api/v1"
const send = (email: string, purpose: "login" | "signup", app = "buyer-portal") => api().post(`${P}/auth/email-otp/send`).set("X-Client-App", app).send({ email, purpose })
const verify = (email: string, code: string | undefined, purpose: "login" | "signup", app = "buyer-portal") => api().post(`${P}/auth/email-otp/verify`).set("X-Client-App", app).send({ email, code, purpose })
const reg = (email: string, extra: Record<string, unknown>) => api().post(`${P}/auth/register`).set("X-Client-App", "buyer-portal").send({
  portal: "buyer", acceptTerms: true, ...extra,
  owner: { name: "Otp Owner", email, phone: "9800000003", password: "Str0ng!Passw0rd", designation: "Owner" },
  organization: { legalName: `Otp ${email}`, type: "retail_pharmacy", registrationNumber: "R-3", panVatNumber: "601234533", email, phone: "9800000003" },
  address: { line1: "Main Road", country: "Nepal", province: "Bagmati", district: "Kathmandu", city: "Kathmandu" },
})

describe("email OTP: sign-up verification", () => {
  it("an account cannot be created without a verified email", async () => {
    const r = await reg("noverify@test.np", {})
    expect(r.status).toBe(422)
    const forged = await reg("noverify@test.np", { emailToken: "x".repeat(32) })
    expect(forged.status).toBe(401)
  })

  it("the verified token only works for the same email, once", async () => {
    const t = await emailToken("owner@test.np")
    expect((await reg("someone-else@test.np", { emailToken: t })).status).toBe(422)
    const t2 = await emailToken("owner2@test.np")
    const ok = await reg("owner2@test.np", { emailToken: t2 })
    expect(ok.status).toBe(201)
    expect((await User.findOne({ email: "owner2@test.np" }))?.emailVerified).toBe(true)
    expect((await reg("owner2b@test.np", { emailToken: t2 })).status).toBe(401)
  })
})

describe("email OTP: passwordless sign-in", () => {
  it("only the emailed code signs in; it is single-use", async () => {
    const t = await emailToken("login@test.np")
    await reg("login@test.np", { emailToken: t })
    await send("login@test.np", "login")
    const code = __otpOutbox.get("login:login@test.np")!
    expect(code).toMatch(/^\d{6}$/)
    const wrong = await verify("login@test.np", code === "000000" ? "111111" : "000000", "login")
    expect(wrong.status).toBe(401)
    const ok = await verify("login@test.np", code, "login")
    expect(ok.status).toBe(200)
    expect(ok.body.data.accessToken).toBeTruthy()
    expect((ok.headers["set-cookie"] as unknown as string[]).some((c) => c.startsWith("kmp_buyer_rt="))).toBe(true)
    const reuse = await verify("login@test.np", code, "login")
    expect(reuse.status).toBe(401)
  })

  it("5 wrong attempts destroy the code (no brute force)", async () => {
    const t = await emailToken("brute@test.np")
    await reg("brute@test.np", { emailToken: t })
    await send("brute@test.np", "login")
    const code = __otpOutbox.get("login:brute@test.np")!
    const bad = code === "123456" ? "654321" : "123456"
    for (let i = 0; i < 5; i++) await verify("brute@test.np", bad, "login")
    expect((await verify("brute@test.np", code, "login")).status).toBe(401)
  })

  it("responds identically for unknown emails and sends nothing (no enumeration)", async () => {
    __otpOutbox.delete("login:ghost@test.np")
    const a = await send("ghost@test.np", "login")
    expect(a.status).toBe(200)
    expect(a.body.data.sent).toBe(true)
    expect(__otpOutbox.has("login:ghost@test.np")).toBe(false)
  })

  it("enforces a resend cooldown (the first code stays valid)", async () => {
    const t = await emailToken("cool@test.np")
    await reg("cool@test.np", { emailToken: t })
    await send("cool@test.np", "login")
    const first = __otpOutbox.get("login:cool@test.np")
    await send("cool@test.np", "login")
    expect(__otpOutbox.get("login:cool@test.np")).toBe(first)
  })

  it("accounts with MFA must still enter their authenticator code", async () => {
    const s = await makeSeller()
    await User.updateOne({ _id: s.owner.user._id }, { "mfa.enabled": true, "mfa.secretEnc": "x" })
    await send(s.owner.user.email, "login", "company-portal")
    const code = __otpOutbox.get(`login:${s.owner.user.email}`)!
    const r = await verify(s.owner.user.email, code, "login", "company-portal")
    expect(r.body.data.twoFactorRequired).toBe(true)
    expect(r.body.data.accessToken).toBeUndefined()
  })

  it("is not available on the admin portal", async () => {
    expect((await send("admin@test.np", "login", "admin-portal")).status).toBe(400)
  })
})
