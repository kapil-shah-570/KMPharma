import jwt from "jsonwebtoken"
import { describe, expect, it } from "vitest"
import { encrypt } from "../src/lib/crypto.js"
import { api, makeBuyer, makeSeller, makeUser } from "./factories.js"

const P = "/api/v1"

describe("security hardening", () => {
  it("rejects tokens signed with 'none' or another algorithm", async () => {
    const b = await makeBuyer()
    const claims = { sub: String(b.owner.user._id), sid: "x", portal: "buyer", typ: "access" }
    const none = jwt.sign(claims, "", { algorithm: "none", issuer: "kmpharma", audience: "buyer" } as jwt.SignOptions)
    expect((await api().get(`${P}/buyer/cart`).set("Authorization", `Bearer ${none}`)).status).toBe(401)
    const hs512 = jwt.sign(claims, process.env.JWT_ACCESS_SECRET!, { algorithm: "HS512", issuer: "kmpharma", audience: "buyer" })
    expect((await api().get(`${P}/buyer/cart`).set("Authorization", `Bearer ${hs512}`)).status).toBe(401)
  })

  it("regenerating recovery codes needs a fresh MFA confirmation", async () => {
    const b = await makeBuyer()
    const res = await api().post(`${P}/auth/2fa/recovery-codes`).set("Authorization", b.owner.auth)
    expect(res.status).toBe(403)
    expect(res.body.error.code).toBe("STEP_UP_REQUIRED")
  })

  it("wrong step-up codes share a per-user budget (no brute force by rotating IPs)", async () => {
    const { user, auth } = await makeUser("seller", (await makeSeller()).org._id, "finance_manager", { mfa: { enabled: true, secretEnc: encrypt("JBSWY3DPEHPK3PXP") } })
    void user
    for (let i = 0; i < 10; i++) await api().post(`${P}/auth/step-up`).set("Authorization", auth).send({ code: "000000" })
    const res = await api().post(`${P}/auth/step-up`).set("Authorization", auth).send({ code: "000000" })
    expect(res.status).toBe(429)
  })

  it("staff cannot be scoped to another organization's branches", async () => {
    const b = await makeBuyer(), other = await makeBuyer()
    const res = await api().post(`${P}/buyer/employees`).set("Authorization", b.owner.auth).send({ name: "Hari", email: "hari@x.np", role: "pharmacist", branchIds: [String(other.branch._id)] })
    expect(res.status).toBe(404)
    // Array-valued query params don't crash the list (type confusion).
    expect((await api().get(`${P}/buyer/employees?search[]=a&search[]=b`).set("Authorization", b.owner.auth)).status).toBe(200)
  })

  it("authenticated responses are never cached; auth responses are never compressed (BREACH)", async () => {
    const b = await makeBuyer()
    const r = await api().get(`${P}/buyer/cart`).set("Authorization", b.owner.auth)
    expect(r.headers["cache-control"]).toBe("private, no-store")
    const me = await api().get(`${P}/auth/me`).set("Authorization", b.owner.auth).set("Accept-Encoding", "gzip, br")
    expect(me.headers["content-encoding"]).toBeUndefined()
  })

  it("public cache varies on Authorization and ignores cache-flooding URLs", async () => {
    const ok = await api().get(`${P}/marketplace/categories`)
    expect(String(ok.headers.vary)).toMatch(/Authorization/i)
    const flood = `${P}/marketplace/products?${Array.from({ length: 20 }, (_, i) => `p${i}=${i}`).join("&")}`
    expect((await api().get(flood)).headers["x-cache"]).toBeUndefined()
    expect((await api().get(flood)).headers["x-cache"]).toBeUndefined()
  })
})
