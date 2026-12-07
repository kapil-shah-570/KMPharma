import { Router, type NextFunction, type Request, type Response } from "express"
import type { PipelineStage } from "mongoose"
import { z } from "zod"
import { AppError, notFound } from "../lib/errors.js"
import { ok } from "../lib/http.js"
import { toMajor } from "../lib/money.js"
import { isOid, oid } from "../lib/mongo.js"
import { escapeRegex } from "../lib/query.js"
import { zId } from "../lib/validators.js"
import { authenticate } from "../middleware/auth.js"
import { validateBody } from "../middleware/validate.js"
import { cachePublic } from "../middleware/response-cache.js"
import { Category, Product } from "../modules/catalog/catalog.models.js"
import { Favourite, Placement, Review } from "../modules/commerce/models.js"
import { fileRefs } from "../modules/files/files.service.js"
import { License, Organization } from "../modules/identity/models.js"
import { Batch } from "../modules/inventory/inventory.models.js"
import { logoMap, supplierSummary } from "../modules/orders/dto.js"
import { SellerOrder } from "../modules/orders/order.models.js"
import { quoteItems } from "../modules/pricing/quote.service.js"
import { evaluate } from "../modules/pricing/eligibility.js"
import { quoteLine, type RuleInput } from "../modules/pricing/engine.js"
import { PriceRule, Promotion } from "../modules/pricing/pricing.models.js"
import { buyerCategory } from "../modules/pricing/eligibility.js"
import { getSettings } from "../modules/settings/settings.model.js"
import { activeRules } from "../modules/compliance/rules.model.js"
import { verifyAccess } from "../modules/auth/tokens.js"

export const marketplaceRouter = Router()

/** Optional buyer identity: anonymous visitors get catalogue data without wholesale prices. */
async function viewer(req: Request, res: Response, next: NextFunction) {
  const h = req.get("authorization")
  if (!h?.startsWith("Bearer ")) return next()
  try { if (verifyAccess(h.slice(7)).portal !== "buyer") return next() } catch { return next() }
  return authenticate("buyer")(req, res, next)
}
// Anonymous catalogue reads are served from Redis (signed-in buyers always get live, personalised data).
marketplaceRouter.use(cachePublic(60))
marketplaceRouter.use(viewer)

type ProductDoc = InstanceType<typeof Product>
type OrgDoc = InstanceType<typeof Organization>
const PUBLIC = { status: "active" }

/** Builds marketplace product DTOs; price fields are only populated when the viewer is eligible. */
async function productCards(products: ProductDoc[], buyer: OrgDoc | null, opts: { full?: boolean } = {}) {
  if (!products.length) return []
  const now = new Date()
  const ids = products.map((p) => p._id)
  const [sellers, cats, files, rules, promos, stock, favs, settings] = await Promise.all([
    Organization.find({ _id: { $in: products.map((p) => p.orgId) } }),
    Category.find({ _id: { $in: products.map((p) => p.categoryId) } }).select("name slug").lean(),
    fileRefs(products.flatMap((p) => (opts.full ? [...p.imageIds, ...(p.documentIds ?? [])] : p.imageIds.slice(0, 1)))),
    PriceRule.find({ productId: { $in: ids }, deactivatedAt: null, effectiveFrom: { $lte: now }, $or: [{ effectiveTo: null }, { effectiveTo: { $gte: now } }] }),
    Promotion.find({ productIds: { $in: ids }, status: "active", startsAt: { $lte: now }, endsAt: { $gte: now } }).lean(),
    Batch.aggregate([{ $match: { productId: { $in: ids }, status: "available", expiresAt: { $gt: now } } }, { $group: { _id: "$productId", qty: { $sum: { $max: [0, { $subtract: ["$quantity", { $add: ["$reserved", "$quarantined", "$damaged"] }] }] } }, nearest: { $min: "$expiresAt" } } }]),
    buyer ? Favourite.find({ orgId: buyer._id, kind: "products", refId: { $in: ids } }).select("refId").lean() : [],
    getSettings(),
  ])
  const regRules = await activeRules()
  const sById = new Map(sellers.map((s) => [String(s._id), s]))
  const cById = new Map(cats.map((c) => [String(c._id), c]))
  const stBy = new Map(stock.map((s: { _id: unknown; qty: number; nearest: Date }) => [String(s._id), s]))
  const favSet = new Set(favs.map((f) => String(f.refId)))
  const logo = await logoMap(sellers)
  const cat = buyer ? buyerCategory(buyer.type) : undefined
  const eq = opts.full ? await Product.aggregate([{ $match: { ...PUBLIC, equivalenceKey: { $in: products.map((p) => p.equivalenceKey) } } }, { $group: { _id: "$equivalenceKey", n: { $sum: 1 } } }]) : []
  const eqBy = new Map(eq.map((e) => [e._id, e.n - 1]))
  // Only the product's own seller may price or promote it.
  const sellerOfProduct = new Map(products.map((p) => [String(p._id), String(p.orgId)]))
  const rulesByProduct = new Map<string, typeof rules>()
  for (const r of rules) { const k = String(r.productId); if (sellerOfProduct.get(k) !== String(r.orgId)) continue; const a = rulesByProduct.get(k); if (a) a.push(r); else rulesByProduct.set(k, [r]) }
  const promosByProduct = new Map<string, typeof promos>()
  for (const x of promos) for (const id of x.productIds) { const k = String(id); if (sellerOfProduct.get(k) !== String(x.orgId)) continue; const a = promosByProduct.get(k); if (a) a.push(x); else promosByProduct.set(k, [x]) }

  return Promise.all(products.map(async (p) => {
    const seller = sById.get(String(p.orgId))!
    const el = await evaluate(buyer, p, seller, regRules)
    const toRule = (r: InstanceType<typeof PriceRule>): RuleInput => ({ id: String(r._id), type: r.type, variantId: r.variantId ? String(r.variantId) : null, buyerCategory: r.buyerCategory ?? null, customerId: r.customerId ? String(r.customerId) : null, tiers: r.tiers.map((t) => ({ minQty: t.minQty, maxQty: t.maxQty ?? null, unitPrice: t.unitPrice })), minOrderQty: r.minOrderQty ?? null, maxOrderQty: r.maxOrderQty ?? null, effectiveFrom: r.effectiveFrom, effectiveTo: r.effectiveTo ?? null, deactivatedAt: r.deactivatedAt ?? null, priority: r.priority })
    const myRules = (rulesByProduct.get(String(p._id)) ?? []).map(toRule)
    const priceFor = (variant?: ProductDoc["variants"][number]) => {
      // Public price list (admin setting "publicPricing", on by default): guests and buyers awaiting verification see the
      // standard price: base wholesale + quantity tiers only. Contract and buyer-category prices are never public, and
      // controlled/narcotic products never show a public price. Purchasing still requires a verified, eligible buyer.
      const publicPrice = !el.priceVisible && settings.policies?.publicPricing !== false && (el.visibility === "login_required" || el.visibility === "verification_required") && !["controlled", "narcotic"].includes(p.prescriptionClass)
      if (!el.priceVisible && !publicPrice) return { visibility: el.visibility, currency: "NPR", mrp: toMajor(variant?.mrp ?? p.mrp) }
      const rulesFor = publicPrice ? myRules.filter((r) => !r.customerId && !r.buyerCategory) : myRules
      const moq = variant?.minOrderQty ?? p.minOrderQty ?? 1
      const q = quoteLine({ productId: String(p._id), variantId: variant ? String(variant._id) : undefined, prescriptionClass: p.prescriptionClass, basePrice: variant?.wholesalePrice ?? p.wholesalePrice, mrp: variant?.mrp ?? p.mrp ?? null, minOrderQty: moq, maxOrderQty: null, taxRate: p.tax?.rate ?? 0, taxInclusive: !!p.tax?.inclusive, taxable: p.tax?.taxable !== false, quantity: moq, buyerOrgId: publicPrice ? undefined : buyer ? String(buyer._id) : undefined, buyerCategory: publicPrice ? undefined : cat, at: now, maxDiscountPct: settings.policies?.maxDiscountPct ?? 100 }, rulesFor, [])
      const tierRule = rulesFor.filter((r) => r.type === "quantity_tier" && (!r.variantId || r.variantId === (variant ? String(variant._id) : null))).sort((a, b) => b.priority - a.priority)[0]
      return { visibility: "visible", audience: publicPrice ? "public" : "buyer", currency: "NPR", mrp: toMajor(variant?.mrp ?? p.mrp), basePrice: toMajor(q.unitBasePrice), eligiblePrice: toMajor(q.unitPrice), priceSource: q.priceSource, tiers: tierRule?.tiers.map((t) => ({ minQty: t.minQty, maxQty: t.maxQty ?? undefined, unitPrice: toMajor(t.unitPrice) })) }
    }
    const st = stBy.get(String(p._id))
    const qty = st?.qty ?? 0
    const offers = (promosByProduct.get(String(p._id)) ?? []).filter((x) => (!x.customerIds?.length || (buyer && x.customerIds.some((c) => String(c) === String(buyer._id)))) && !["controlled", "narcotic"].includes(p.prescriptionClass))
    const c = cById.get(String(p.categoryId))
    return {
      id: String(p._id), slug: p.slug, name: p.name, brandName: p.brandName, genericName: p.genericName, composition: p.activeIngredients, manufacturer: p.manufacturer,
      supplier: supplierSummary(seller, logo), category: { id: String(p.categoryId), slug: c?.slug ?? "", name: c?.name ?? "" },
      strength: p.strength, dosageForm: p.dosageForm, packageSize: p.packageSize, unit: p.unit,
      images: (opts.full ? p.imageIds : p.imageIds.slice(0, 1)).map((id) => files.get(String(id))).filter(Boolean),
      description: opts.full ? p.description : undefined, registrationNumber: p.registrationNumber, regulatoryClass: p.regulatoryClass, prescriptionClass: p.prescriptionClass, storage: p.storage,
      price: priceFor(), minOrderQty: p.minOrderQty, maxOrderQty: p.maxOrderQty,
      availability: p.availability === "made_to_order" ? "made_to_order" : qty <= 0 ? "out_of_stock" : qty < Math.max(10, (p.minOrderQty ?? 1) * 5) ? "limited" : "in_stock",
      // Exact stock is shown only to signed-in verified buyers; the public sees availability bands.
      availableQty: el.priceVisible ? qty : undefined,
      batchInfo: el.priceVisible && st?.nearest ? { nearestExpiry: st.nearest, minRemainingShelfLifeMonths: settings.policies?.minShelfLifeMonths } : undefined,
      offers: el.priceVisible ? offers.map((x) => ({ id: String(x._id), label: x.name, type: x.type, description: x.type === "buy_x_get_y" ? `Buy ${x.buyQty} get ${x.getQty} free` : x.type === "percentage" || x.type === "quantity_discount" || x.type === "bulk_order" ? `${x.value}% off${x.minQty ? ` on ${x.minQty}+` : ""}` : `NPR ${x.value} off`, endsAt: x.endsAt })) : [],
      deliveryEstimateDays: { min: 2, max: 5 }, deliveryOptions: [...new Set([...(p.deliveryOptions ?? ["standard"]), ...(["refrigerated", "frozen"].includes(p.storage?.condition ?? "") ? ["cold_chain"] : [])])],
      returnPolicy: opts.full ? p.returnPolicy : undefined,
      documents: opts.full ? (p.documentIds ?? []).map((id) => files.get(String(id))).filter((f) => f && !/license|registration/i.test(f.name)) : [],
      variants: p.variants.filter((v) => v.status === "active").map((v) => ({ id: String(v._id), name: v.name, packageSize: v.packageSize, sku: v.sku, price: priceFor(v), minOrderQty: v.minOrderQty })),
      equivalenceKey: p.equivalenceKey, equivalentCount: opts.full ? eqBy.get(p.equivalenceKey) ?? 0 : undefined,
      purchasable: el.purchasable, purchaseRestriction: el.purchasable ? undefined : el.reason, isFavourite: favSet.has(String(p._id)), createdAt: p.createdAt,
    }
  }))
}

async function viewerOrg(req: Request) { return req.ctx?.orgId ? Organization.findById(req.ctx.orgId) : null }
const verifiedSellerIds = async () => (await Organization.find({ kind: "seller", status: "verified" }).distinct("_id"))

/* ------------------------------- Home-page slider banners ------------------------------- */
/** Live banners for this viewer: inside their schedule, for guests / signed-in buyers (optionally by buyer type). */
async function homeBanners(buyer: OrgDoc | null) {
  const now = new Date()
  const audience = buyer ? ["all", "buyers"] : ["all", "guests"]
  const list = await Placement.find({ kind: "banner", status: "active", startsAt: { $lte: now }, endsAt: { $gte: now }, audience: { $in: audience } }).sort({ priority: 1, createdAt: -1 }).limit(10)
  const visible = list.filter((b) => b.audience !== "buyers" || !b.buyerTypes?.length || (buyer && b.buyerTypes.includes(buyer.type)))
  const files = await fileRefs(visible.map((b) => b.imageFileId))
  return visible.filter((b) => b.imageFileId && files.has(String(b.imageFileId))).map((b) => ({ id: String(b._id), title: b.name, subtitle: b.subtitle, ctaLabel: b.ctaLabel, imageUrl: files.get(String(b.imageFileId))!.url, linkUrl: b.link }))
}
marketplaceRouter.get("/banners", async (req, res) => ok(res, await homeBanners(await viewerOrg(req))))
/** Performance counters (views when a slide is shown, clicks when it is opened). Ids are validated; counts only go up by 1. */
marketplaceRouter.post("/banners/:id/:event", async (req, res) => {
  const event = String(req.params.event)
  if (!isOid(String(req.params.id)) || (event !== "view" && event !== "click")) throw notFound("Banner")
  await Placement.updateOne({ _id: String(req.params.id), kind: "banner" }, { $inc: { [event === "view" ? "impressions" : "clicks"]: 1 } })
  ok(res, { ok: true })
})

/* ------------------------------- Home & categories ------------------------------- */
marketplaceRouter.get("/home", async (req, res) => {
  const buyer = await viewerOrg(req)
  const sellerIds = await verifiedSellerIds()
  const base = { ...PUBLIC, orgId: { $in: sellerIds } }
  const now = new Date()
  const promoProductIds = await Promotion.find({ status: "active", startsAt: { $lte: now }, endsAt: { $gte: now } }).distinct("productIds")
  const bulkIds = await Promotion.find({ status: "active", type: "bulk_order", startsAt: { $lte: now }, endsAt: { $gte: now } }).distinct("productIds")
  const best = await SellerOrder.aggregate([{ $match: { placedAt: { $gte: new Date(Date.now() - 30 * 864e5) }, status: { $nin: ["cancelled", "rejected"] } } }, { $unwind: "$items" }, { $group: { _id: "$items.productId", n: { $sum: "$items.quantity" } } }, { $sort: { n: -1 } }, { $limit: 12 }])
  const [featured, offers, bulk, recent, sellers, cats, buyers, districts] = await Promise.all([
    Product.find({ ...base, _id: { $in: best.map((b) => b._id) } }).limit(12), Product.find({ ...base, _id: { $in: promoProductIds }, prescriptionClass: { $nin: ["controlled", "narcotic"] } }).limit(12),
    Product.find({ ...base, _id: { $in: bulkIds } }).limit(12), Product.find(base).sort({ createdAt: -1 }).limit(12),
    Organization.find({ _id: { $in: sellerIds } }).sort({ verifiedAt: -1 }).limit(8),
    Product.aggregate([{ $match: base }, { $group: { _id: "$categoryId", n: { $sum: 1 } } }, { $sort: { n: -1 } }, { $limit: 12 }, { $lookup: { from: "categories", localField: "_id", foreignField: "_id", as: "c" } }, { $unwind: "$c" }]),
    Organization.countDocuments({ kind: "buyer", status: "verified" }), Organization.distinct("address.district", { status: "verified" }),
  ])
  const logo = await logoMap(sellers)
  ok(res, {
    banners: await homeBanners(buyer),
    stats: { suppliers: sellerIds.length, products: await Product.countDocuments(base), buyers, districts: districts.length },
    featuredSuppliers: sellers.map((s) => supplierSummary(s, logo)),
    featuredProducts: await productCards(featured.length ? featured : recent, buyer), wholesaleOffers: await productCards(offers, buyer), bulkOffers: await productCards(bulk, buyer),
    popularCategories: cats.map((c) => ({ id: String(c._id), slug: c.c.slug, name: c.c.name, productCount: c.n })), recentProducts: await productCards(recent, buyer),
  })
})
marketplaceRouter.get("/categories", async (_req, res) => {
  const sellerIds = await verifiedSellerIds()
  const [cats, counts] = await Promise.all([Category.find({ active: true }).sort({ position: 1, name: 1 }).lean(), Product.aggregate([{ $match: { ...PUBLIC, orgId: { $in: sellerIds } } }, { $group: { _id: "$categoryId", n: { $sum: 1 } } }])])
  const by = new Map(counts.map((c) => [String(c._id), c.n]))
  ok(res, cats.map((c) => ({ id: String(c._id), slug: c.slug, name: c.name, parentId: c.parentId ? String(c.parentId) : undefined, productCount: by.get(String(c._id)) ?? 0 })))
})

/* ------------------------------- Search ------------------------------- */
const SORTS: Record<string, Record<string, 1 | -1>> = { newest: { createdAt: -1 }, "-createdAt": { createdAt: -1 }, createdAt: { createdAt: 1 }, name: { name: 1 }, "-name": { name: -1 }, price_asc: { wholesalePrice: 1 }, price_desc: { wholesalePrice: -1 }, relevance: { score: -1 } }
const listOf = (v: unknown) => (typeof v === "string" && v && v !== "all" ? v.split(",").map((x) => x.trim()).filter(Boolean).slice(0, 30) : undefined)

marketplaceRouter.get("/products", async (req, res) => {
  const q = req.query as Record<string, string>
  const buyer = await viewerOrg(req)
  const page = Math.max(1, Number(q.page) || 1), limit = Math.min(48, Number(q.limit) || 24)
  const sellerIds = await verifiedSellerIds()
  const match: Record<string, unknown> = { ...PUBLIC, orgId: { $in: sellerIds } }
  const text = (q.q ?? q.search ?? "").trim().slice(0, 100)
  if (text) {
    const rx = new RegExp(escapeRegex(text), "i")
    // Optional search scope from the search bar: name | generic | brand | manufacturer | category.
    const scoped: Record<string, Record<string, unknown>[]> = { name: [{ name: rx }], generic: [{ genericName: rx }, { "activeIngredients.name": rx }], brand: [{ brandName: rx }], manufacturer: [{ manufacturer: rx }] }
    if (q.field === "category") match.categoryId = { $in: await Category.find({ name: rx, active: true }).distinct("_id") }
    else match.$or = (Object.hasOwn(scoped, q.field ?? "") ? scoped[q.field] : undefined) ?? [{ name: rx }, { genericName: rx }, { brandName: rx }, { manufacturer: rx }, { "activeIngredients.name": rx }, { sku: rx }]
  }
  const cats = listOf(q.category ?? q.categoryId)
  if (cats) { const ids = await Category.find({ $or: [{ slug: { $in: cats } }, { _id: { $in: cats.filter(isOid) } }] }).distinct("_id"); const children = await Category.find({ parentId: { $in: ids } }).distinct("_id"); match.categoryId = { $in: [...ids, ...children] } }
  const mf = listOf(q.manufacturer); if (mf) match.manufacturer = { $in: mf }
  const sup = listOf(q.supplier ?? q.supplierId); if (sup) { const sIds = await Organization.find({ kind: "seller", $or: [{ slug: { $in: sup } }, { _id: { $in: sup.filter(isOid) } }] }).distinct("_id"); match.orgId = { $in: sIds.filter((id) => sellerIds.some((s) => String(s) === String(id))) } }
  for (const f of ["dosageForm", "strength", "packageSize", "prescriptionClass"] as const) { const v = listOf(q[f]); if (v) match[f] = { $in: v } }
  const prov = listOf(q.province); if (prov) { const sIds = await Organization.find({ _id: { $in: sellerIds }, "address.province": { $in: prov } }).distinct("_id"); match.orgId = { $in: sIds } }
  const generic = q.generic?.trim(); if (generic) match.genericName = new RegExp(`^${escapeRegex(generic)}$`, "i")
  if (q.delivery === "cold_chain") match["storage.condition"] = { $in: ["refrigerated", "frozen"] }
  if (q.offers === "true" || q.offers === "bulk") {
    const now = new Date()
    const ids = await Promotion.distinct("productIds", { status: "active", startsAt: { $lte: now }, endsAt: { $gte: now }, ...(q.offers === "bulk" ? { type: { $in: ["bulk_order", "quantity_discount"] } } : {}) })
    match._id = { $in: ids }
    match.prescriptionClass = { $nin: ["controlled", "narcotic"] }
  }
  if (q.featured === "true") {
    const top = await SellerOrder.aggregate([{ $match: { placedAt: { $gte: new Date(Date.now() - 30 * 864e5) }, status: { $nin: ["cancelled", "rejected"] } } }, { $unwind: "$items" }, { $group: { _id: "$items.productId", n: { $sum: "$items.quantity" } } }, { $sort: { n: -1 } }, { $limit: 200 }])
    if (top.length) match._id = { $in: top.map((t) => t._id) }
  }
  if (q.inStock === "true") match._id = { $in: await Batch.distinct("productId", { status: "available", expiresAt: { $gt: new Date() }, $expr: { $gt: [{ $subtract: ["$quantity", { $add: ["$reserved", "$quarantined", "$damaged"] }] }, 0] } }) }
  // Price filters apply to base price only for viewers allowed to see prices (no price probing by anonymous users).
  if (buyer?.status === "verified" && (q.minPrice || q.maxPrice)) match.wholesalePrice = { ...(q.minPrice ? { $gte: Math.round(Number(q.minPrice) * 100) } : {}), ...(q.maxPrice ? { $lte: Math.round(Number(q.maxPrice) * 100) } : {}) }
  // Copy: SORTS is shared across requests and must never be mutated.
  const sort: Record<string, 1 | -1> = { ...(SORTS[q.sort ?? ""] ?? (text ? { name: 1 } : { createdAt: -1 })) }
  if (!buyer || buyer.status !== "verified") delete sort.wholesalePrice
  const facetBase: PipelineStage[] = [{ $match: match }]
  const [items, total, facets] = await Promise.all([
    Product.find(match).sort({ ...sort, _id: 1 }).skip((page - 1) * limit).limit(limit),
    Product.countDocuments(match),
    Product.aggregate([...facetBase, { $facet: {
      categories: [{ $group: { _id: "$categoryId", count: { $sum: 1 } } }, { $lookup: { from: "categories", localField: "_id", foreignField: "_id", as: "c" } }, { $unwind: "$c" }, { $project: { _id: 0, id: { $toString: "$_id" }, name: "$c.name", count: 1 } }, { $sort: { count: -1 } }, { $limit: 30 }],
      manufacturers: [{ $group: { _id: "$manufacturer", count: { $sum: 1 } } }, { $project: { _id: 0, value: "$_id", count: 1 } }, { $sort: { count: -1 } }, { $limit: 30 }],
      suppliers: [{ $group: { _id: "$orgId", count: { $sum: 1 } } }, { $lookup: { from: "organizations", localField: "_id", foreignField: "_id", as: "o" } }, { $unwind: "$o" }, { $project: { _id: 0, id: { $toString: "$_id" }, name: "$o.legalName", count: 1 } }, { $sort: { count: -1 } }, { $limit: 30 }],
      dosageForms: [{ $group: { _id: "$dosageForm", count: { $sum: 1 } } }, { $project: { _id: 0, value: "$_id", count: 1 } }, { $sort: { count: -1 } }],
      strengths: [{ $group: { _id: "$strength", count: { $sum: 1 } } }, { $project: { _id: 0, value: "$_id", count: 1 } }, { $sort: { count: -1 } }, { $limit: 30 }],
      packageSizes: [{ $group: { _id: "$packageSize", count: { $sum: 1 } } }, { $project: { _id: 0, value: "$_id", count: 1 } }, { $sort: { count: -1 } }, { $limit: 30 }],
      price: [{ $group: { _id: null, min: { $min: "$wholesalePrice" }, max: { $max: "$wholesalePrice" } } }],
    } }]),
  ])
  const f = facets[0] ?? {}
  const provinces = await Organization.aggregate([{ $match: { _id: { $in: [...new Set(items.map((p) => p.orgId))] } } }, { $group: { _id: "$address.province", count: { $sum: 1 } } }, { $project: { _id: 0, value: "$_id", count: 1 } }])
  ok(res, { items: await productCards(items, buyer), meta: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) }, facets: { categories: f.categories ?? [], manufacturers: f.manufacturers ?? [], suppliers: f.suppliers ?? [], dosageForms: f.dosageForms ?? [], strengths: f.strengths ?? [], packageSizes: f.packageSizes ?? [], provinces, priceRange: buyer?.status === "verified" && f.price?.[0] ? { min: toMajor(f.price[0].min), max: toMajor(f.price[0].max) } : undefined } })
})

marketplaceRouter.get("/suggest", async (req, res) => {
  const q = String(req.query.q ?? "").trim().slice(0, 60)
  if (q.length < 1) return ok(res, { products: [], generics: [], brands: [], manufacturers: [], categories: [] })
  // One character: prefix matches only (cheap and relevant); longer input also matches inside words.
  const rx = q.length === 1 ? new RegExp(`^${escapeRegex(q)}`, "i") : new RegExp(`^${escapeRegex(q)}|\\b${escapeRegex(q)}`, "i")
  const base = { ...PUBLIC, orgId: { $in: await verifiedSellerIds() } }
  const [ps, generics, brands, mfs, cats] = await Promise.all([
    Product.find({ ...base, $or: [{ name: rx }, { genericName: rx }, { brandName: rx }] }).select("slug name genericName manufacturer").limit(8).lean(),
    Product.distinct("genericName", { ...base, genericName: rx }), Product.distinct("brandName", { ...base, brandName: rx }), Product.distinct("manufacturer", { ...base, manufacturer: rx }),
    Category.find({ active: true, name: rx }).select("slug name").limit(5).lean(),
  ])
  ok(res, { products: ps.map((p) => ({ slug: p.slug, name: p.name, genericName: p.genericName, manufacturer: p.manufacturer })), generics: generics.slice(0, 6), brands: brands.slice(0, 6), manufacturers: mfs.slice(0, 6), categories: cats.map((c) => ({ id: String(c._id), slug: c.slug, name: c.name })) })
})

async function findPublicProduct(slugOrId: string) {
  const p = await Product.findOne({ ...PUBLIC, ...(isOid(slugOrId) ? { _id: slugOrId } : { slug: slugOrId }) })
  if (!p) throw notFound("Product")
  const seller = await Organization.findById(p.orgId).select("status")
  if (seller?.status !== "verified") throw notFound("Product")
  return p
}
marketplaceRouter.get("/products/by-id/:id", async (req, res) => ok(res, (await productCards([await findPublicProduct(String(req.params.id))], await viewerOrg(req), { full: true }))[0]))
marketplaceRouter.get("/products/:slug", async (req, res) => ok(res, (await productCards([await findPublicProduct(String(req.params.slug))], await viewerOrg(req), { full: true }))[0]))
marketplaceRouter.get("/products/:slug/equivalents", async (req, res) => {
  const p = await findPublicProduct(String(req.params.slug))
  const limit = Math.min(40, Number(req.query.limit) || 20)
  const others = await Product.find({ ...PUBLIC, equivalenceKey: p.equivalenceKey, _id: { $ne: p._id }, orgId: { $in: await verifiedSellerIds() } }).limit(limit)
  const cards = await productCards(others, await viewerOrg(req))
  ok(res, cards, { page: 1, limit, total: cards.length, totalPages: 1 })
})

/* ------------------------------- Suppliers ------------------------------- */
async function supplierDTO(o: OrgDoc, buyer: OrgDoc | null, full = false) {
  const logo = await logoMap([o])
  const base = supplierSummary(o, logo)
  const [count, rating] = await Promise.all([Product.countDocuments({ orgId: o._id, ...PUBLIC }), Review.aggregate([{ $match: { sellerOrgId: o._id, status: "published" } }, { $group: { _id: null, avg: { $avg: "$rating" }, n: { $sum: 1 } } }])])
  const extra = full ? await (async () => {
    const [cats, lic, stats, fav] = await Promise.all([
      Product.aggregate([{ $match: { orgId: o._id, ...PUBLIC } }, { $group: { _id: "$categoryId" } }, { $lookup: { from: "categories", localField: "_id", foreignField: "_id", as: "c" } }, { $unwind: "$c" }, { $project: { _id: 0, id: { $toString: "$_id" }, name: "$c.name" } }]),
      License.find({ orgId: o._id, status: "verified" }).select("type number expiresAt").lean(),
      SellerOrder.aggregate([{ $match: { sellerOrgId: o._id, placedAt: { $gte: new Date(Date.now() - 180 * 864e5) } } }, { $group: { _id: null, n: { $sum: 1 }, d: { $sum: { $cond: [{ $in: ["$status", ["delivered", "completed"]] }, 1, 0] } }, c: { $sum: { $cond: [{ $in: ["$status", ["cancelled", "rejected"]] }, 1, 0] } } } }]),
      buyer ? Favourite.findOne({ orgId: buyer._id, kind: "suppliers", refId: o._id }).lean() : null,
    ])
    const s = stats[0]
    return { about: o.about, verifiedAt: o.verifiedAt, memberSince: o.createdAt, categories: cats, licenses: lic.map((l) => ({ type: l.type, number: l.number, expiresAt: l.expiresAt, verified: true })), metrics: { fulfilmentRate: s?.n ? Math.round((s.d / Math.max(1, s.n - s.c)) * 1000) / 10 : undefined }, deliveryRegions: o.deliveryRegions ?? [], minOrderValue: toMajor(o.minOrderValue), isFavourite: !!fav, isPreferred: !!fav?.preferred }
  })() : {}
  return { ...base, productCount: count, rating: rating[0] ? { average: Math.round(rating[0].avg * 10) / 10, count: rating[0].n } : undefined, ...extra }
}
/** Supplier list cards for a whole page in 3 queries (logos, product counts, ratings) instead of 3 per supplier. */
async function supplierCards(orgs: OrgDoc[]) {
  const ids = orgs.map((o) => o._id)
  const [logo, counts, ratings] = await Promise.all([
    logoMap(orgs),
    Product.aggregate([{ $match: { orgId: { $in: ids }, ...PUBLIC } }, { $group: { _id: "$orgId", n: { $sum: 1 } } }]),
    Review.aggregate([{ $match: { sellerOrgId: { $in: ids }, status: "published" } }, { $group: { _id: "$sellerOrgId", avg: { $avg: "$rating" }, n: { $sum: 1 } } }]),
  ])
  const countBy = new Map(counts.map((c: { _id: unknown; n: number }) => [String(c._id), c.n]))
  const rateBy = new Map(ratings.map((r: { _id: unknown; avg: number; n: number }) => [String(r._id), r]))
  return orgs.map((o) => {
    const r = rateBy.get(String(o._id))
    return { ...supplierSummary(o, logo), productCount: countBy.get(String(o._id)) ?? 0, rating: r ? { average: Math.round(r.avg * 10) / 10, count: r.n } : undefined }
  })
}
marketplaceRouter.get("/suppliers", async (req, res) => {
  const q = req.query as Record<string, string>
  const page = Math.max(1, Number(q.page) || 1), limit = Math.min(48, Number(q.limit) || 24)
  const filter: Record<string, unknown> = { kind: "seller", status: "verified" }
  if (q.search) filter.legalName = new RegExp(escapeRegex(q.search.slice(0, 100)), "i")
  if (q.type && q.type !== "all") filter.type = q.type
  if (q.province && q.province !== "all") filter["address.province"] = q.province
  const [items, total] = await Promise.all([Organization.find(filter).sort({ legalName: 1 }).skip((page - 1) * limit).limit(limit), Organization.countDocuments(filter)])
  ok(res, await supplierCards(items), { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) })
})
marketplaceRouter.get("/suppliers/:slug", async (req, res) => {
  const s = String(req.params.slug)
  const o = await Organization.findOne({ kind: "seller", status: "verified", ...(isOid(s) ? { _id: s } : { slug: s }) })
  if (!o) throw notFound("Supplier")
  ok(res, await supplierDTO(o, await viewerOrg(req), true))
})
export { oid }
