import type { Types } from "mongoose"
import { AppError } from "../../lib/errors.js"
import { Product } from "../catalog/catalog.models.js"
import { Organization } from "../identity/models.js"
import { availableByProduct } from "../inventory/stock.service.js"
import { getSettings } from "../settings/settings.model.js"
import { applyBulkOffers, quoteLine, type LineQuote, type PromotionInput, type RuleInput } from "./engine.js"
import { buyerCategory, evaluate, type Eligibility } from "./eligibility.js"
import { activeRules } from "../compliance/rules.model.js"
import { PriceRule, Promotion } from "./pricing.models.js"

export interface QuoteItemInput { productId: string; variantId?: string; quantity: number; itemId?: string }

type ProductDoc = InstanceType<typeof Product>
type OrgDoc = InstanceType<typeof Organization>

export interface QuotedLine extends LineQuote {
  itemId?: string
  product: ProductDoc
  sellerOrgId: string
  eligibility: Eligibility
  availableQty: number
  issues: string[]
}

export interface QuotedGroup {
  seller: OrgDoc
  lines: QuotedLine[]
  subtotal: number
  discount: number
  tax: number
  total: number
  minOrderValue?: number
  meetsMinimum: boolean
}

const toRule = (r: InstanceType<typeof PriceRule>): RuleInput => ({
  id: String(r._id), type: r.type, variantId: r.variantId ? String(r.variantId) : null, buyerCategory: r.buyerCategory ?? null,
  customerId: r.customerId ? String(r.customerId) : null, tiers: r.tiers.map((t) => ({ minQty: t.minQty, maxQty: t.maxQty ?? null, unitPrice: t.unitPrice })),
  minOrderQty: r.minOrderQty ?? null, maxOrderQty: r.maxOrderQty ?? null, effectiveFrom: r.effectiveFrom, effectiveTo: r.effectiveTo ?? null,
  deactivatedAt: r.deactivatedAt ?? null, priority: r.priority,
})
const toPromo = (p: InstanceType<typeof Promotion>): PromotionInput => ({
  id: String(p._id), name: p.name, type: p.type, value: p.value ?? null, minQty: p.minQty ?? null, buyQty: p.buyQty ?? null, getQty: p.getQty ?? null,
  maxDiscount: p.maxDiscount ?? null, minOrderValue: p.minOrderValue ?? null, buyerCategories: p.buyerCategories ?? [], customerIds: (p.customerIds ?? []).map(String),
  startsAt: p.startsAt, endsAt: p.endsAt, usageLimit: p.usageLimit ?? null, usedCount: p.usedCount, status: p.status,
  productIds: (p.productIds ?? []).map(String),
})

/**
 * Prices a set of lines for a buyer. Returns per-seller groups with full breakdown, eligibility and stock issues.
 * Lines the buyer may not purchase are returned with issues (and zero totals) rather than silently dropped.
 */
export async function quoteItems(buyer: OrgDoc | null, items: QuoteItemInput[], at = new Date()) {
  if (!items.length) return { groups: [] as QuotedGroup[], issues: [] as { itemId?: string; supplierId?: string; code: string; message: string }[] }
  const productIds = [...new Set(items.map((i) => i.productId))]
  const products = await Product.find({ _id: { $in: productIds } })
  const byId = new Map(products.map((p) => [String(p._id), p]))
  const sellerIds = [...new Set(products.map((p) => String(p.orgId)))]
  const [sellers, rules, promos, stock, settings, regRules] = await Promise.all([
    Organization.find({ _id: { $in: sellerIds } }),
    PriceRule.find({ productId: { $in: productIds }, deactivatedAt: null, effectiveFrom: { $lte: at }, $or: [{ effectiveTo: null }, { effectiveTo: { $gte: at } }] }),
    Promotion.find({ productIds: { $in: productIds }, status: { $in: ["active", "scheduled"] }, startsAt: { $lte: at }, endsAt: { $gte: at } }),
    availableByProduct(productIds),
    getSettings(),
    activeRules(),
  ])
  const sellerById = new Map(sellers.map((s) => [String(s._id), s]))
  // Only the product's own seller may price it: a rule or promotion owned by another organization is ignored.
  const ownedBySeller = (orgId: unknown, productId: unknown) => String(byId.get(String(productId))?.orgId) === String(orgId)
  const rulesByProduct = groupBy(rules.filter((r) => ownedBySeller(r.orgId, r.productId)), (r) => String(r.productId))
  const promosByProduct = new Map<string, PromotionInput[]>()
  for (const p of promos) {
    const input = toPromo(p)
    for (const pid of p.productIds) {
      const k = String(pid)
      if (!ownedBySeller(p.orgId, k)) continue
      if (!promosByProduct.has(k)) promosByProduct.set(k, [])
      promosByProduct.get(k)!.push(input)
    }
  }
  const maxDiscountPct = settings.policies?.maxDiscountPct ?? 100
  const cat = buyer ? buyerCategory(buyer.type) : undefined
  const globalIssues: { itemId?: string; supplierId?: string; code: string; message: string }[] = []

  const lines: QuotedLine[] = []
  for (const it of items) {
    const product = byId.get(it.productId)
    if (!product) {
      globalIssues.push({ itemId: it.itemId, code: "PRODUCT_UNAVAILABLE", message: "A product in your cart is no longer available" })
      continue
    }
    const seller = sellerById.get(String(product.orgId))!
    const variant = it.variantId ? product.variants.find((v) => String(v._id) === it.variantId) : undefined
    if (it.variantId && (!variant || variant.status !== "active")) {
      globalIssues.push({ itemId: it.itemId, code: "VARIANT_UNAVAILABLE", message: `${product.name}: selected pack is unavailable` })
      continue
    }
    const eligibility = await evaluate(buyer, product, seller, regRules)
    const q = quoteLine({
      productId: String(product._id), variantId: it.variantId, prescriptionClass: product.prescriptionClass,
      basePrice: variant?.wholesalePrice ?? product.wholesalePrice, mrp: variant?.mrp ?? product.mrp ?? null,
      minOrderQty: variant?.minOrderQty ?? product.minOrderQty ?? 1, maxOrderQty: variant?.maxOrderQty ?? product.maxOrderQty ?? null,
      taxRate: product.tax?.rate ?? 0, taxInclusive: !!product.tax?.inclusive, taxable: product.tax?.taxable !== false,
      quantity: it.quantity, buyerOrgId: buyer ? String(buyer._id) : undefined, buyerCategory: cat, at, maxDiscountPct,
    }, (rulesByProduct.get(String(product._id)) ?? []).map(toRule), promosByProduct.get(String(product._id)) ?? [])
    const availableQty = stock.get(String(product._id)) ?? 0
    const issues = [...q.warnings.filter((w) => w.startsWith("Minimum") || w.startsWith("Maximum"))]
    if (!eligibility.purchasable) issues.push(eligibility.reason ?? "Not available for your organization")
    if (availableQty < it.quantity + q.freeQty) issues.push(availableQty > 0 ? `Only ${availableQty} units in stock` : "Out of stock")
    lines.push({ ...q, itemId: it.itemId, product, sellerOrgId: String(product.orgId), eligibility, availableQty, issues })
  }

  const groups: QuotedGroup[] = []
  for (const [sellerId, sellerLines] of groupBy(lines, (l) => l.sellerOrgId)) {
    const seller = sellerById.get(sellerId)!
    const bulkPromos = [...new Map(sellerLines.flatMap((l) => promosByProduct.get(l.productId) ?? []).filter((p) => p.type === "bulk_order").map((p) => [p.id, p])).values()]
    const priced = applyBulkOffers(sellerLines, bulkPromos, { at, buyerOrgId: buyer ? String(buyer._id) : undefined, buyerCategory: cat, maxDiscountPct }) as QuotedLine[]
    const subtotal = priced.reduce((s, l) => s + l.lineSubtotal, 0)
    const discount = priced.reduce((s, l) => s + l.discount, 0)
    const tax = priced.reduce((s, l) => s + l.tax, 0)
    const total = priced.reduce((s, l) => s + l.total, 0)
    const minOrderValue = seller.minOrderValue ?? undefined
    groups.push({ seller, lines: priced, subtotal, discount, tax, total, minOrderValue, meetsMinimum: !minOrderValue || subtotal - discount >= minOrderValue })
  }
  return { groups, issues: globalIssues }
}

/** Throws if any line is not purchasable / out of stock / below MOQ / group below minimum (used at place time). */
export function assertPlaceable(groups: QuotedGroup[]) {
  for (const g of groups) {
    if (!g.meetsMinimum) throw new AppError("NOT_ELIGIBLE", `${g.seller.legalName} requires a minimum order of ${(g.minOrderValue ?? 0) / 100}`)
    for (const l of g.lines) {
      if (l.issues.length) throw new AppError(l.eligibility.purchasable ? "INSUFFICIENT_STOCK" : "NOT_ELIGIBLE", `${l.product.name}: ${l.issues[0]}`)
    }
  }
}

function groupBy<T>(xs: T[], key: (x: T) => string) {
  const m = new Map<string, T[]>()
  for (const x of xs) {
    const k = key(x)
    if (!m.has(k)) m.set(k, [])
    m.get(k)!.push(x)
  }
  return m
}

export type { Types }
