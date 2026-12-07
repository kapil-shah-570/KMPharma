import supertest from "supertest"
import { createApp } from "../src/app.js"
import { signAccess } from "../src/modules/auth/tokens.js"
import { Category, Product } from "../src/modules/catalog/catalog.models.js"
import { Branch, DeliveryAddress, License, Member, Organization, User } from "../src/modules/identity/models.js"
import { ROLE_PRESETS, type Portal } from "../src/modules/identity/permissions.js"
import { Batch, Warehouse } from "../src/modules/inventory/inventory.models.js"

export const app = createApp()
export const api = () => supertest(app)
let n = 0
const uid = () => `${Date.now().toString(36)}${(n++).toString(36)}`
const address = { line1: "New Road 12", country: "Nepal", province: "Bagmati", district: "Kathmandu", city: "Kathmandu" }

export function tokenFor(userId: unknown, portal: Portal, sid = `sid-${uid()}`) {
  return `Bearer ${signAccess({ sub: String(userId), sid, portal })}`
}

export async function makeUser(portal: Portal, orgId: unknown, role: string, extra: Record<string, unknown> = {}) {
  const u = await User.create({ kind: portal, name: `${role} ${uid()}`, email: `${uid()}@test.np`, passwordHash: "x", status: "active", emailVerified: true, ...(portal === "admin" ? { mfa: { enabled: true } } : {}), ...extra })
  const perms = role === "custom" ? (extra.permissions as string[]) ?? [] : [...(ROLE_PRESETS[portal][role] ?? [])]
  await Member.create({ orgId: orgId ?? undefined, userId: u._id, portal, role, permissions: perms })
  return { user: u, auth: tokenFor(u._id, portal) }
}

export async function makeSeller(opts: { status?: string } = {}) {
  const org = await Organization.create({ kind: "seller", type: "manufacturer", legalName: `Seller ${uid()}`, slug: `seller-${uid()}`, registrationNumber: "REG-1", panVatNumber: "123456789", address, email: `${uid()}@seller.np`, phone: "9800000000", status: opts.status ?? "verified", payoutAccount: { bankName: "NIC Asia", accountName: "Seller", accountNumberMasked: "••••1234", verified: true } })
  const owner = await makeUser("seller", org._id, "owner")
  const warehouse = await Warehouse.create({ orgId: org._id, name: "Main", code: `W${uid()}`, address, coldChain: true })
  return { org, owner, warehouse }
}

export async function makeBuyer(opts: { type?: string; eligibility?: Record<string, boolean>; status?: string } = {}) {
  const org = await Organization.create({ kind: "buyer", type: opts.type ?? "retail_pharmacy", legalName: `Pharmacy ${uid()}`, registrationNumber: "REG-2", panVatNumber: "987654321", address, email: `${uid()}@buyer.np`, phone: "9811111111", status: opts.status ?? "verified", eligibility: opts.eligibility ?? { otc: true, prescription: true, controlled: false, narcotic: false } })
  const owner = await makeUser("buyer", org._id, "owner")
  const branch = await Branch.create({ orgId: org._id, name: "Main branch", code: `B${uid()}`, address, isDefault: true })
  const addr = await DeliveryAddress.create({ orgId: org._id, branchId: branch._id, label: "Shop", contactName: "Ram", contactPhone: "9811111111", ...address, isDefault: true })
  await License.create({ orgId: org._id, orgKind: "buyer", type: "pharmacy_license", number: `PL-${uid()}`, fileId: org._id, status: "verified", expiresAt: new Date(Date.now() + 365 * 864e5) })
  return { org, owner, branch, address: addr }
}

let category: unknown
export async function makeCategory() {
  category ??= (await Category.findOne({ slug: "test-cat" }))?._id ?? (await Category.create({ name: "Test", slug: "test-cat" }))._id
  return category
}

export async function makeProduct(sellerOrgId: unknown, extra: Record<string, unknown> = {}) {
  return Product.create({
    orgId: sellerOrgId, name: `Paracetamol ${uid()}`, slug: `p-${uid()}`, brandName: "Cetamol", genericName: "Paracetamol", manufacturer: "Acme", categoryId: await makeCategory(),
    activeIngredients: [{ name: "Paracetamol", strength: "500mg" }], strength: "500mg", dosageForm: "tablet", packageSize: "10x10", unit: "box", sku: `SKU-${uid()}`,
    prescriptionClass: "otc", mrp: 20000, wholesalePrice: 10000, tax: { taxable: true, rate: 13, inclusive: false }, minOrderQty: 1, status: "active", registration: { status: "verified" }, ...extra,
  })
}

export async function makeBatch(product: { _id: unknown; orgId: unknown }, warehouseId: unknown, qty: number, extra: Record<string, unknown> = {}) {
  return Batch.create({ orgId: product.orgId, productId: product._id, warehouseId, batchNumber: `BN-${uid()}`, manufacturedAt: new Date(Date.now() - 30 * 864e5), expiresAt: new Date(Date.now() + 720 * 864e5), quantity: qty, ...extra })
}

/** Runs the email-OTP sign-up verification and returns the emailToken that registration requires. */
export async function emailToken(email: string, app = "buyer-portal") {
  const { __otpOutbox } = await import("../src/modules/auth/email-otp.js")
  await api().post("/api/v1/auth/email-otp/send").set("X-Client-App", app).send({ email, purpose: "signup" })
  const code = __otpOutbox.get(`signup:${email.toLowerCase()}`)
  const r = await api().post("/api/v1/auth/email-otp/verify").set("X-Client-App", app).send({ email, purpose: "signup", code })
  return r.body.data.emailToken as string
}
