/**
 * Demo data for local exploration (NOT for production): a verified supplier with stocked products and a promotion,
 * and a verified pharmacy buyer. Idempotent: re-running skips existing demo records.
 *   Seller login:  seller@demo.kmpharma.local / Demo-Seller-2026!
 *   Buyer login:   buyer@demo.kmpharma.local  / Demo-Buyer-2026!
 */
import crypto from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import argon2 from "argon2"
import mongoose from "mongoose"
import { isProd } from "../config/env.js"
import { logger } from "../lib/logger.js"
import { connectMongo } from "../lib/mongo.js"
import { redis } from "../lib/redis.js"
import { putObject } from "../integrations/storage.js"
import { Category, Product } from "../modules/catalog/catalog.models.js"
import { FileObject } from "../modules/files/file.model.js"
import { Branch, DeliveryAddress, License, Member, Organization, User } from "../modules/identity/models.js"
import { ROLE_PRESETS } from "../modules/identity/permissions.js"
import { Batch, Warehouse } from "../modules/inventory/inventory.models.js"
import { PriceRule, Promotion } from "../modules/pricing/pricing.models.js"

const address = { line1: "Teku Road 4", country: "Nepal", province: "Bagmati", district: "Kathmandu", city: "Kathmandu" }
const PRODUCTS = [
  { name: "Cetamol 500mg Tablet", generic: "Paracetamol", strength: "500mg", form: "tablet", pack: "10x10", cls: "otc", price: 9500, mrp: 14000, cat: "analgesics-and-antipyretics" },
  { name: "Amoxyclav 625 Tablet", generic: "Amoxicillin + Clavulanic acid", strength: "625mg", form: "tablet", pack: "10x6", cls: "prescription", price: 128000, mrp: 165000, cat: "antibiotics" },
  { name: "Glucomet 500 SR", generic: "Metformin", strength: "500mg", form: "tablet", pack: "10x10", cls: "prescription", price: 22000, mrp: 30000, cat: "antidiabetics" },
  { name: "Amlotens 5", generic: "Amlodipine", strength: "5mg", form: "tablet", pack: "10x10", cls: "prescription", price: 18000, mrp: 26000, cat: "cardiovascular" },
  { name: "Salbair Inhaler 100mcg", generic: "Salbutamol", strength: "100mcg", form: "inhaler", pack: "200 doses", cls: "prescription", price: 31000, mrp: 42000, cat: "respiratory" },
  { name: "Omez 20 Capsule", generic: "Omeprazole", strength: "20mg", form: "capsule", pack: "10x10", cls: "prescription", price: 26000, mrp: 36000, cat: "gastrointestinal" },
  { name: "Vitaplex B-Complex", generic: "Vitamin B complex", strength: "Multi", form: "capsule", pack: "10x10", cls: "otc", price: 15000, mrp: 22000, cat: "vitamins-and-supplements" },
  { name: "Insulex 40IU/ml Vial", generic: "Insulin (human)", strength: "40IU/ml", form: "injection", pack: "10ml vial", cls: "prescription", price: 42000, mrp: 52000, cat: "antidiabetics", cold: true },
]

async function user(kind: "seller" | "buyer", email: string, name: string, password: string, orgId: unknown) {
  let u = await User.findOne({ kind, email })
  if (!u) {
    u = await User.create({ kind, name, email, passwordHash: await argon2.hash(password, { type: argon2.argon2id }), status: "active", emailVerified: true, phone: "9800000000", phoneVerified: true })
    await Member.create({ orgId, userId: u._id, portal: kind, role: "owner", permissions: [...ROLE_PRESETS[kind].owner] })
  }
  return u
}

async function main() {
  if (isProd) throw new Error("Refusing to load demo data in production")
  await connectMongo()

  const seller = (await Organization.findOne({ slug: "himalaya-pharma-demo" })) ?? (await Organization.create({ kind: "seller", type: "manufacturer", legalName: "Himalaya Pharma Labs (Demo)", slug: "himalaya-pharma-demo", registrationNumber: "DEMO-REG-001", panVatNumber: "600000001", address, email: "sales@himalaya-demo.np", phone: "014000001", status: "verified", verifiedAt: new Date(), about: "WHO-GMP certified manufacturer of essential medicines.", minOrderValue: 500000, payoutAccount: { bankName: "Demo Bank", accountName: "Himalaya Pharma Labs", accountNumberMasked: "••••4321", verified: true } }))
  const sellerUser = await user("seller", "seller@demo.kmpharma.local", "Asha Shrestha", "Demo-Seller-2026!", seller._id)
  const wh = (await Warehouse.findOne({ orgId: seller._id, code: "KTM-1" })) ?? (await Warehouse.create({ orgId: seller._id, name: "Kathmandu Central", code: "KTM-1", address, coldChain: true, coldChainVerified: true }))

  const buyer = (await Organization.findOne({ legalName: "Sagarmatha Pharmacy (Demo)" })) ?? (await Organization.create({ kind: "buyer", type: "retail_pharmacy", legalName: "Sagarmatha Pharmacy (Demo)", registrationNumber: "DEMO-REG-002", panVatNumber: "600000002", address: { ...address, city: "Lalitpur", district: "Lalitpur" }, email: "orders@sagarmatha-demo.np", phone: "015000002", status: "verified", verifiedAt: new Date(), eligibility: { otc: true, prescription: true, controlled: false, narcotic: false } }))
  await user("buyer", "buyer@demo.kmpharma.local", "Ramesh Karki", "Demo-Buyer-2026!", buyer._id)
  if (!(await Branch.exists({ orgId: buyer._id }))) {
    const br = await Branch.create({ orgId: buyer._id, name: "Pulchowk branch", code: "PUL", address: { ...address, city: "Lalitpur", district: "Lalitpur" }, isDefault: true, licenseNumber: "PL-DEMO-77" })
    await DeliveryAddress.create({ orgId: buyer._id, branchId: br._id, label: "Pharmacy counter", contactName: "Ramesh Karki", contactPhone: "9800000002", ...address, city: "Lalitpur", district: "Lalitpur", isDefault: true })
    await License.create({ orgId: buyer._id, orgKind: "buyer", type: "pharmacy_license", number: "PL-DEMO-77", fileId: buyer._id, status: "verified", expiresAt: new Date(Date.now() + 365 * 864e5), verification: { method: "registry_lookup", reference: "DEMO" } })
  }

  const cats = new Map((await Category.find().lean()).map((c) => [c.slug, c._id]))
  let created = 0
  for (const [i, d] of PRODUCTS.entries()) {
    const slug = `${d.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-demo`
    if (await Product.exists({ slug })) continue
    const p = await Product.create({
      orgId: seller._id, name: d.name, slug, brandName: d.name.split(" ")[0], genericName: d.generic, manufacturer: "Himalaya Pharma Labs", categoryId: cats.get(d.cat) ?? [...cats.values()][0],
      activeIngredients: [{ name: d.generic, strength: d.strength }], strength: d.strength, dosageForm: d.form, packageSize: d.pack, unit: "box", sku: `HPL-${String(i + 1).padStart(3, "0")}`,
      prescriptionClass: d.cls, wholesalePrice: d.price, mrp: d.mrp, tax: { taxable: true, rate: 13, inclusive: false }, minOrderQty: d.cls === "otc" ? 5 : 2, lowStockThreshold: 20,
      status: "active", registration: { status: "verified", reference: "DDA-DEMO" }, registrationNumber: `DDA-${1000 + i}`,
      storage: { condition: d.cold ? "refrigerated" : "room_temperature", ...(d.cold ? { minTempC: 2, maxTempC: 8 } : {}) },
      description: `${d.generic} ${d.strength} ${d.form}. Manufactured under WHO-GMP. Demo listing.`,
    })
    await Batch.create({ orgId: seller._id, productId: p._id, warehouseId: wh._id, batchNumber: `HPL${26}${String(i + 1).padStart(3, "0")}A`, manufacturedAt: new Date(Date.now() - 60 * 864e5), expiresAt: new Date(Date.now() + (540 + i * 30) * 864e5), quantity: 400 + i * 60, costPrice: Math.round(d.price * 0.62) })
    await PriceRule.create({ orgId: seller._id, productId: p._id, name: "Volume tiers", type: "quantity_tier", tiers: [{ minQty: 1, maxQty: 49, unitPrice: d.price }, { minQty: 50, unitPrice: Math.round(d.price * 0.94) }], effectiveFrom: new Date(Date.now() - 864e5), priority: 10 })
    created++
  }
  // Product photos (original demo packshots in ./demo-images). Also attached to demo products created earlier without images.
  const imgDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "demo-images")
  let images = 0
  for (const p of await Product.find({ orgId: seller._id, slug: /-demo$/, "imageIds.0": { $exists: false } })) {
    const file = path.join(imgDir, `${p.slug}.png`)
    if (!fs.existsSync(file)) continue
    const buf = fs.readFileSync(file)
    const key = `seller/${seller._id}/product_image/${crypto.randomUUID()}-${p.slug}.png`
    await putObject("public", key, buf, "image/png")
    const f = await FileObject.create({ orgId: seller._id, uploadedBy: sellerUser._id, portal: "seller", purpose: "product_image", visibility: "public", key, name: `${p.slug}.png`, mimeType: "image/png", size: buf.length, sha256: crypto.createHash("sha256").update(buf).digest("hex") })
    p.imageIds = [f._id] as never
    await p.save()
    images++
  }

  const otcIds = await Product.find({ orgId: seller._id, prescriptionClass: "otc" }).distinct("_id")
  if (!(await Promotion.exists({ orgId: seller._id, name: "Dashain wholesale scheme" }))) await Promotion.create({ orgId: seller._id, name: "Dashain wholesale scheme", type: "percentage", campaign: "festival", value: 8, productIds: otcIds, startsAt: new Date(Date.now() - 864e5), endsAt: new Date(Date.now() + 30 * 864e5), status: "active" })

  logger.info({ products: created, images }, "demo data ready. Seller: seller@demo.kmpharma.local / Demo-Seller-2026!  Buyer: buyer@demo.kmpharma.local / Demo-Buyer-2026!")
}

main().then(() => Promise.allSettled([mongoose.disconnect(), redis.quit()])).then(() => process.exit(0)).catch((e) => { logger.error({ err: e }, "demo seed failed"); process.exit(1) })
