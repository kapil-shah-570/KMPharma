/**
 * Pricing & discount engine — the ONLY place prices are computed.
 * All amounts are integer minor units. The result is an auditable breakdown stored as the order snapshot.
 */
import { pctOf, toMinor } from "../../lib/money.js"

export type PriceSource = "standard" | "tier" | "buyer_category" | "contract" | "promotion"

export interface RuleInput {
  id: string
  type: "standard" | "quantity_tier" | "buyer_category" | "contract" | "negotiated"
  variantId?: string | null
  buyerCategory?: string | null
  customerId?: string | null
  tiers: { minQty: number; maxQty?: number | null; unitPrice: number }[]
  minOrderQty?: number | null
  maxOrderQty?: number | null
  effectiveFrom: Date
  effectiveTo?: Date | null
  deactivatedAt?: Date | null
  priority: number
}

export interface PromotionInput {
  id: string
  name: string
  type: "percentage" | "fixed_amount" | "quantity_discount" | "buy_x_get_y" | "bulk_order"
  value?: number | null
  minQty?: number | null
  buyQty?: number | null
  getQty?: number | null
  maxDiscount?: number | null
  minOrderValue?: number | null
  buyerCategories?: string[]
  customerIds?: string[]
  startsAt: Date
  endsAt: Date
  usageLimit?: number | null
  usedCount: number
  status: string
  /** Products the promotion covers (bulk offers only discount these lines). Empty/undefined = every line. */
  productIds?: string[]
}

export interface LineContext {
  productId: string
  variantId?: string
  prescriptionClass: string
  basePrice: number
  mrp?: number | null
  minOrderQty: number
  maxOrderQty?: number | null
  taxRate: number
  taxInclusive: boolean
  taxable: boolean
  quantity: number
  buyerOrgId?: string
  buyerCategory?: string
  at: Date
  maxDiscountPct: number
}

export interface LineQuote {
  productId: string
  variantId?: string
  quantity: number
  unitBasePrice: number
  unitPrice: number
  priceSource: PriceSource
  appliedRuleId?: string
  lineSubtotal: number
  discounts: { label: string; amount: number; promotionId?: string }[]
  discount: number
  freeQty: number
  taxRate: number
  tax: number
  total: number
  minOrderQty: number
  maxOrderQty?: number
  moqMet: boolean
  warnings: string[]
  appliedPromotionId?: string
  taxInclusive: boolean
  prescriptionClass: string
}

const isActive = (r: { effectiveFrom: Date; effectiveTo?: Date | null; deactivatedAt?: Date | null }, at: Date) =>
  !r.deactivatedAt && r.effectiveFrom <= at && (!r.effectiveTo || r.effectiveTo >= at)

const tierFor = (r: RuleInput, qty: number) =>
  [...r.tiers].sort((a, b) => b.minQty - a.minQty).find((t) => qty >= t.minQty && (t.maxQty == null || qty <= t.maxQty))

/** Precedence: contract → negotiated → buyer category → quantity tier → standard → product base price. */
const PRECEDENCE: RuleInput["type"][] = ["contract", "negotiated", "buyer_category", "quantity_tier", "standard"]
const SOURCE: Record<RuleInput["type"], PriceSource> = { contract: "contract", negotiated: "contract", buyer_category: "buyer_category", quantity_tier: "tier", standard: "standard" }

export function resolveUnitPrice(ctx: LineContext, rules: RuleInput[]) {
  const applicable = rules.filter((r) => isActive(r, ctx.at) && (!r.variantId || r.variantId === ctx.variantId))
  for (const type of PRECEDENCE) {
    const candidates = applicable.filter((r) => {
      if (r.type !== type) return false
      if ((type === "contract" || type === "negotiated") && (!ctx.buyerOrgId || r.customerId !== ctx.buyerOrgId)) return false
      if (type === "buyer_category" && r.buyerCategory !== ctx.buyerCategory) return false
      return true
    })
    const matched = candidates
      .map((r) => ({ r, tier: tierFor(r, ctx.quantity) }))
      .filter((x) => x.tier)
      .sort((a, b) => b.r.priority - a.r.priority || a.tier!.unitPrice - b.tier!.unitPrice)
    if (matched.length) {
      const { r, tier } = matched[0]
      return { unitPrice: tier!.unitPrice, source: SOURCE[type], ruleId: r.id, minOrderQty: r.minOrderQty ?? undefined, maxOrderQty: r.maxOrderQty ?? undefined }
    }
  }
  return { unitPrice: ctx.basePrice, source: "standard" as PriceSource, ruleId: undefined, minOrderQty: undefined, maxOrderQty: undefined }
}

function promotionEligible(p: PromotionInput, ctx: LineContext) {
  if (p.status !== "active" && p.status !== "scheduled") return false
  if (p.startsAt > ctx.at || p.endsAt < ctx.at) return false
  if (p.usageLimit != null && p.usedCount >= p.usageLimit) return false
  if (p.customerIds?.length && (!ctx.buyerOrgId || !p.customerIds.includes(ctx.buyerOrgId))) return false
  if (p.buyerCategories?.length && (!ctx.buyerCategory || !p.buyerCategories.includes(ctx.buyerCategory))) return false
  return true
}

/** Discount for a single promotion on a line (line-level types only). */
function promotionValue(p: PromotionInput, unitPrice: number, qty: number) {
  const subtotal = unitPrice * qty
  let amount = 0
  let freeQty = 0
  switch (p.type) {
    case "percentage": amount = pctOf(subtotal, p.value ?? 0); break
    case "fixed_amount": amount = Math.min(subtotal, toMinor(p.value ?? 0) * qty); break // value is NPR (major units) off per unit
    case "quantity_discount": amount = qty >= (p.minQty ?? Infinity) ? pctOf(subtotal, p.value ?? 0) : 0; break
    case "buy_x_get_y": if (p.buyQty && p.getQty && qty >= p.buyQty) freeQty = Math.floor(qty / p.buyQty) * p.getQty; break
    case "bulk_order": break // order-level, applied per seller group
  }
  if (p.maxDiscount != null) amount = Math.min(amount, p.maxDiscount)
  return { amount: Math.max(0, Math.min(amount, subtotal)), freeQty }
}

function computeTax(net: number, rate: number, inclusive: boolean, taxable: boolean) {
  if (!taxable || rate <= 0) return { tax: 0, total: net }
  if (inclusive) {
    const tax = net - Math.round(net / (1 + rate / 100))
    return { tax, total: net }
  }
  const tax = Math.round((net * rate) / 100)
  return { tax, total: net + tax }
}

/**
 * Quote one line.
 * Stacking policy: at most one line-level promotion (best value for the buyer); promotions do not stack on
 * contract/negotiated prices; promotions never apply to controlled/narcotic products; total discount is capped by
 * maxDiscountPct; unit price is capped at MRP (regulated maximum).
 */
export function quoteLine(ctx: LineContext, rules: RuleInput[], promotions: PromotionInput[]): LineQuote {
  const warnings: string[] = []
  const r = resolveUnitPrice(ctx, rules)
  let unitPrice = r.unitPrice
  if (ctx.mrp != null && unitPrice > ctx.mrp) {
    warnings.push("Price capped at MRP")
    unitPrice = ctx.mrp
  }
  const minOrderQty = r.minOrderQty ?? ctx.minOrderQty
  const maxOrderQty = r.maxOrderQty ?? ctx.maxOrderQty ?? undefined
  const lineSubtotal = unitPrice * ctx.quantity
  const discounts: LineQuote["discounts"] = []
  if (ctx.basePrice > unitPrice && r.source !== "standard") {
    discounts.push({ label: r.source === "contract" ? "Contract price" : r.source === "buyer_category" ? "Buyer category price" : "Quantity tier price", amount: (ctx.basePrice - unitPrice) * ctx.quantity })
  }

  let promoDiscount = 0
  let freeQty = 0
  let appliedPromotionId: string | undefined
  const regulated = ctx.prescriptionClass === "controlled" || ctx.prescriptionClass === "narcotic"
  if (regulated && promotions.length) warnings.push("Promotions do not apply to controlled or narcotic products")
  if (!regulated && r.source !== "contract") {
    let best: { p: PromotionInput; amount: number; freeQty: number; value: number } | null = null
    for (const p of promotions) {
      if (p.type === "bulk_order" || !promotionEligible(p, ctx)) continue
      const v = promotionValue(p, unitPrice, ctx.quantity)
      const value = v.amount + v.freeQty * unitPrice
      if (value > 0 && (!best || value > best.value)) best = { p, ...v, value }
    }
    if (best) {
      promoDiscount = best.amount
      freeQty = best.freeQty
      appliedPromotionId = best.p.id
      if (best.amount > 0) discounts.push({ label: best.p.name, amount: best.amount, promotionId: best.p.id })
      if (best.freeQty > 0) discounts.push({ label: `${best.p.name}: ${best.freeQty} free`, amount: 0, promotionId: best.p.id })
    }
  }

  const cap = pctOf(lineSubtotal, ctx.maxDiscountPct)
  if (promoDiscount > cap) {
    warnings.push(`Discount capped at ${ctx.maxDiscountPct}%`)
    promoDiscount = cap
  }
  const net = lineSubtotal - promoDiscount
  const { tax, total } = computeTax(net, ctx.taxRate, ctx.taxInclusive, ctx.taxable)
  const moqMet = ctx.quantity >= minOrderQty
  if (!moqMet) warnings.push(`Minimum order quantity is ${minOrderQty}`)
  if (maxOrderQty && ctx.quantity > maxOrderQty) warnings.push(`Maximum order quantity is ${maxOrderQty}`)
  return {
    productId: ctx.productId, variantId: ctx.variantId, quantity: ctx.quantity, unitBasePrice: ctx.basePrice, unitPrice, priceSource: promoDiscount > 0 ? "promotion" : r.source,
    appliedRuleId: r.ruleId, lineSubtotal, discounts, discount: promoDiscount, freeQty, taxRate: ctx.taxable ? ctx.taxRate : 0, tax, total,
    minOrderQty, maxOrderQty, moqMet, warnings, appliedPromotionId, taxInclusive: ctx.taxInclusive, prescriptionClass: ctx.prescriptionClass,
  }
}

/**
 * Order-level bulk offers for one seller group; discount distributed pro-rata so line snapshots stay consistent.
 * Same stacking policy as line promotions: never on lines that already carry a promotion, never on contract prices,
 * never on controlled/narcotic products, and only on the products the offer lists.
 */
export function applyBulkOffers(lines: LineQuote[], promotions: PromotionInput[], ctx: Pick<LineContext, "at" | "buyerOrgId" | "buyerCategory" | "maxDiscountPct">) {
  const open = (l: LineQuote) => !l.appliedPromotionId && l.priceSource !== "contract" && l.prescriptionClass !== "controlled" && l.prescriptionClass !== "narcotic"
  const covers = (p: PromotionInput, l: LineQuote) => !p.productIds?.length || p.productIds.includes(l.productId)
  let best: { p: PromotionInput; amount: number; base: number } | null = null
  for (const p of promotions) {
    if (p.type !== "bulk_order" || !promotionEligible(p, { ...ctx, quantity: 0 } as LineContext)) continue
    const base = lines.filter((l) => open(l) && covers(p, l)).reduce((s, l) => s + l.lineSubtotal, 0)
    if (base === 0 || base < (p.minOrderValue ?? Infinity)) continue
    const amount = Math.min(pctOf(base, p.value ?? 0), p.maxDiscount ?? Infinity, pctOf(base, ctx.maxDiscountPct))
    if (amount > 0 && (!best || amount > best.amount)) best = { p, amount, base }
  }
  if (!best) return lines
  const { p, amount, base } = best
  const targets = lines.map((l, i) => (open(l) && covers(p, l) ? i : -1)).filter((i) => i >= 0)
  const lastTarget = targets[targets.length - 1]
  let remaining = amount
  return lines.map((l, i) => {
    if (!targets.includes(i)) return l
    const share = i === lastTarget ? remaining : Math.round((amount * l.lineSubtotal) / base)
    remaining -= share
    const net = l.lineSubtotal - l.discount - share
    const { tax, total } = computeTax(net, l.taxRate, l.taxInclusive, l.taxRate > 0)
    return { ...l, discount: l.discount + share, discounts: [...l.discounts, { label: p.name, amount: share, promotionId: p.id }], tax, total, appliedPromotionId: p.id, priceSource: "promotion" as PriceSource }
  })
}
