import { PriceRule } from "../src/modules/pricing/pricing.models.js"
import { PlatformSettings, invalidateSettings } from "../src/modules/settings/settings.model.js"
import { describe, expect, it } from "vitest"
import { api, emailToken, makeBuyer, makeProduct, makeSeller, makeUser, tokenFor } from "./factories.js"
import { FileObject } from "../src/modules/files/file.model.js"
import { Session } from "../src/modules/identity/models.js"

const P = "/api/v1"
const strongPw = "Str0ng!Passw0rd"

describe("auth", () => {
  it("registers a buyer org as pending, logs in, and rotates refresh tokens with reuse detection", async () => {
    const reg = await api().post(`${P}/auth/register`).set("X-Client-App", "buyer-portal").send({
      portal: "buyer", acceptTerms: true, emailToken: await emailToken("sita@pharmacy.np"),
      owner: { name: "Sita Sharma", email: "sita@pharmacy.np", phone: "9800000001", password: strongPw, designation: "Owner" },
      organization: { legalName: "Sita Pharmacy", type: "retail_pharmacy", registrationNumber: "REG-99", panVatNumber: "601234567", email: "info@sita.np", phone: "9800000001" },
      address: { line1: "Lakeside", country: "Nepal", province: "Gandaki", district: "Kaski", city: "Pokhara" },
    })
    expect(reg.status).toBe(201)
    const login = await api().post(`${P}/auth/login`).set("X-Client-App", "buyer-portal").send({ email: "sita@pharmacy.np", password: strongPw })
    expect(login.status).toBe(200)
    expect(login.body.data.accessToken).toBeTruthy()
    const cookie = login.headers["set-cookie"]?.[0] as string
    expect(cookie).toMatch(/^kmp_buyer_rt=/)
    expect(cookie).toMatch(/HttpOnly/i)

    const me = await api().get(`${P}/auth/me`).set("Authorization", `Bearer ${login.body.data.accessToken}`)
    expect(me.status).toBe(200)
    expect(me.body.data.organization.status).toBe("pending")

    const r1 = await api().post(`${P}/auth/refresh`).set("X-Client-App", "buyer-portal").set("Cookie", cookie.split(";")[0])
    expect(r1.status).toBe(200)
    // Replaying the old (rotated) refresh token revokes the whole session.
    const replay = await api().post(`${P}/auth/refresh`).set("X-Client-App", "buyer-portal").set("Cookie", cookie.split(";")[0])
    expect(replay.status).toBe(401)
    const next = r1.headers["set-cookie"]?.[0] as string
    const afterReuse = await api().post(`${P}/auth/refresh`).set("X-Client-App", "buyer-portal").set("Cookie", next.split(";")[0])
    expect(afterReuse.status).toBe(401)
    // The session that was replayed is revoked (other sessions, e.g. from registration, are untouched).
    const sid = JSON.parse(Buffer.from(login.body.data.accessToken.split(".")[1], "base64url").toString()).sid
    expect((await Session.findById(sid))?.revokedAt).toBeTruthy()
  })

  it("rejects wrong passwords without revealing account existence", async () => {
    const a = await api().post(`${P}/auth/login`).set("X-Client-App", "buyer-portal").send({ email: "nobody@x.np", password: "whatever" })
    const b = await api().post(`${P}/auth/login`).set("X-Client-App", "buyer-portal").send({ email: "sita@pharmacy.np", password: "wrong-password" })
    expect(a.status).toBe(b.status)
    expect(a.body.error.message).toBe(b.body.error.message)
  })

  it("a token for one portal cannot be used on another", async () => {
    const { owner } = await makeSeller()
    const res = await api().get(`${P}/buyer/cart`).set("Authorization", owner.auth)
    expect(res.status).toBe(401)
  })

  it("admin access requires MFA enrolment", async () => {
    const { user } = await makeUser("admin", null, "super_admin", { mfa: { enabled: false } })
    const res = await api().get(`${P}/admin/companies`).set("Authorization", tokenFor(user._id, "admin"))
    expect(res.status).toBe(403)
    expect(res.body.error.code).toBe("MFA_ENROLMENT_REQUIRED")
  })
})

describe("permissions and tenant isolation", () => {
  it("a seller cannot read another seller's product, even by id", async () => {
    const a = await makeSeller()
    const b = await makeSeller()
    const p = await makeProduct(b.org._id)
    const res = await api().get(`${P}/company/products/${p._id}`).set("Authorization", a.owner.auth)
    expect(res.status).toBe(404)
  })

  it("client filters cannot override the tenant scope", async () => {
    const a = await makeSeller()
    const b = await makeSeller()
    await makeProduct(b.org._id)
    const res = await api().get(`${P}/company/products`).query({ orgId: String(b.org._id), sellerOrgId: String(b.org._id), status: "active" }).set("Authorization", a.owner.auth)
    expect(res.status).toBe(200)
    expect(res.body.data).toHaveLength(0)
  })

  it("permissions are enforced from the database, not the token", async () => {
    const s = await makeSeller()
    const viewer = await makeUser("seller", s.org._id, "customer_support")
    const res = await api().post(`${P}/company/products`).set("Authorization", viewer.auth).send({})
    expect(res.status).toBe(403)
  })

  it("an employee cannot grant permissions they do not hold", async () => {
    const s = await makeSeller()
    const lead = await makeUser("seller", s.org._id, "custom", { permissions: ["employees:manage", "orders:read"] })
    const res = await api().post(`${P}/company/employees`).set("Authorization", lead.auth).send({ name: "New Hire", email: "new@seller.np", role: "finance_manager" })
    expect(res.status).toBe(403)
  })

  it("private documents are not readable by other organizations", async () => {
    const a = await makeSeller()
    const b = await makeBuyer()
    const f = await FileObject.create({ orgId: a.org._id, uploadedBy: a.owner.user._id, portal: "seller", purpose: "license", visibility: "private", key: "seller/x/license/doc.pdf", name: "doc.pdf", mimeType: "application/pdf", size: 10, sha256: "x" })
    const own = await api().get(`${P}/uploads/${f._id}`).set("Authorization", a.owner.auth)
    expect(own.status).toBe(200)
    expect(own.body.data.url).toContain("signed")
    const other = await api().get(`${P}/uploads/${f._id}`).set("Authorization", b.owner.auth)
    expect(other.status).toBe(404)
  })

  it("admin sensitive operations require step-up MFA", async () => {
    const admin = await makeUser("admin", null, "super_admin")
    const s = await makeSeller()
    const res = await api().post(`${P}/admin/companies/${s.org._id}/suspend`).set("Authorization", admin.auth).send({ reason: "Fraud investigation" })
    expect(res.status).toBe(403)
    expect(res.body.error.code).toBe("STEP_UP_REQUIRED")
  })

  it("guests see the public standard price (with MRP discount) but never contract/category prices", async () => {
    const s = await makeSeller()
    const p = await makeProduct(s.org._id) // MRP 200, wholesale 100
    const vip = await makeBuyer()
    await PriceRule.create({ orgId: s.org._id, productId: p._id, name: "VIP contract", type: "contract", customerId: vip.org._id, tiers: [{ minQty: 1, unitPrice: 6000 }], effectiveFrom: new Date(Date.now() - 864e5), priority: 50 })
    await PriceRule.create({ orgId: s.org._id, productId: p._id, name: "Hospitals", type: "buyer_category", buyerCategory: "pharmacy", tiers: [{ minQty: 1, unitPrice: 7000 }], effectiveFrom: new Date(Date.now() - 864e5), priority: 40 })

    const anon = await api().get(`${P}/marketplace/products/${p.slug}`)
    expect(anon.body.data.price).toMatchObject({ visibility: "visible", audience: "public", mrp: 200, eligiblePrice: 100 })
    expect(anon.body.data.availableQty).toBeUndefined() // exact stock stays private
    const pending = await makeBuyer({ status: "pending" })
    const r2 = await api().get(`${P}/marketplace/products/${p.slug}`).set("Authorization", pending.owner.auth)
    expect(r2.body.data.price.eligiblePrice).toBe(100)
    // The contract buyer still gets their own private price.
    const r3 = await api().get(`${P}/marketplace/products/${p.slug}`).set("Authorization", vip.owner.auth)
    expect(r3.body.data.price).toMatchObject({ audience: "buyer", eligiblePrice: 60 })

    // Controlled products never show a public price.
    const ctl = await makeProduct(s.org._id, { prescriptionClass: "controlled" })
    expect((await api().get(`${P}/marketplace/products/${ctl.slug}`)).body.data.price.eligiblePrice).toBeUndefined()

    // Admin can switch public prices off.
    await PlatformSettings.updateOne({ _id: "platform" }, { $set: { "policies.publicPricing": false } }, { upsert: true })
    await invalidateSettings()
    const off = await api().get(`${P}/marketplace/products/${p.slug}`)
    expect(off.body.data.price.visibility).toBe("login_required")
    expect(off.body.data.price.eligiblePrice).toBeUndefined()
    await PlatformSettings.updateOne({ _id: "platform" }, { $set: { "policies.publicPricing": true } })
    await invalidateSettings()
  })
})
