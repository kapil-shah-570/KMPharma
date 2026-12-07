import { describe, expect, it } from "vitest"
import { applyBulkOffers, quoteLine, resolveUnitPrice, type LineContext, type PromotionInput, type RuleInput } from "../src/modules/pricing/engine.js"
import { computeCommission, pickRule } from "../src/modules/finance/commission.service.js"
import { CommissionRule } from "../src/modules/finance/finance.models.js"

const at = new Date("2026-06-01T00:00:00Z")
const ctx = (o: Partial<LineContext> = {}): LineContext => ({ productId: "p1", prescriptionClass: "otc", basePrice: 10_000, mrp: 15_000, minOrderQty: 1, taxRate: 13, taxInclusive: false, taxable: true, quantity: 10, buyerOrgId: "b1", buyerCategory: "pharmacy", at, maxDiscountPct: 100, ...o })
const rule = (o: Partial<RuleInput>): RuleInput => ({ id: Math.random().toString(36), type: "standard", tiers: [{ minQty: 1, unitPrice: 9_000 }], effectiveFrom: new Date("2026-01-01"), priority: 10, ...o })
const promo = (o: Partial<PromotionInput>): PromotionInput => ({ id: "pr1", name: "Promo", type: "percentage", value: 10, startsAt: new Date("2026-01-01"), endsAt: new Date("2026-12-31"), usedCount: 0, status: "active", ...o })

describe("pricing engine: precedence", () => {
  it("contract beats negotiated, buyer category, tier and standard", () => {
    const rules = [rule({ type: "standard", tiers: [{ minQty: 1, unitPrice: 9_500 }] }), rule({ type: "quantity_tier", tiers: [{ minQty: 5, unitPrice: 9_000 }] }), rule({ type: "buyer_category", buyerCategory: "pharmacy", tiers: [{ minQty: 1, unitPrice: 8_800 }] }), rule({ type: "contract", customerId: "b1", tiers: [{ minQty: 1, unitPrice: 8_000 }] })]
    expect(resolveUnitPrice(ctx(), rules).unitPrice).toBe(8_000)
  })
  it("ignores other customers' contract prices", () => {
    const rules = [rule({ type: "contract", customerId: "other", tiers: [{ minQty: 1, unitPrice: 5_000 }] }), rule({ type: "standard", tiers: [{ minQty: 1, unitPrice: 9_500 }] })]
    expect(resolveUnitPrice(ctx(), rules).unitPrice).toBe(9_500)
  })
  it("ignores expired and deactivated rules", () => {
    const rules = [rule({ type: "standard", tiers: [{ minQty: 1, unitPrice: 1 }], effectiveTo: new Date("2026-02-01") }), rule({ type: "standard", tiers: [{ minQty: 1, unitPrice: 2 }], deactivatedAt: new Date("2026-03-01") })]
    expect(resolveUnitPrice(ctx(), rules).unitPrice).toBe(10_000)
  })
  it("picks the matching quantity tier", () => {
    const tiers = [{ minQty: 1, maxQty: 9, unitPrice: 9_800 }, { minQty: 10, maxQty: 49, unitPrice: 9_200 }, { minQty: 50, unitPrice: 8_700 }]
    expect(resolveUnitPrice(ctx({ quantity: 5 }), [rule({ type: "quantity_tier", tiers })]).unitPrice).toBe(9_800)
    expect(resolveUnitPrice(ctx({ quantity: 10 }), [rule({ type: "quantity_tier", tiers })]).unitPrice).toBe(9_200)
    expect(resolveUnitPrice(ctx({ quantity: 100 }), [rule({ type: "quantity_tier", tiers })]).unitPrice).toBe(8_700)
  })
})

describe("pricing engine: caps and compliance", () => {
  it("caps unit price at MRP", () => {
    const q = quoteLine(ctx({ basePrice: 20_000, mrp: 15_000 }), [], [])
    expect(q.unitPrice).toBeLessThanOrEqual(15_000)
  })
  it("computes tax exclusive of price", () => {
    const q = quoteLine(ctx({ quantity: 10 }), [], [])
    expect(q.lineSubtotal).toBe(100_000)
    expect(q.tax).toBe(13_000)
    expect(q.total).toBe(113_000)
  })
  it("never applies promotions to controlled or narcotic products", () => {
    for (const cls of ["controlled", "narcotic"]) {
      const q = quoteLine(ctx({ prescriptionClass: cls }), [], [promo({ value: 20 })])
      expect(q.discount).toBe(0)
    }
  })
  it("does not stack promotions on top of contract prices", () => {
    const q = quoteLine(ctx(), [rule({ type: "contract", customerId: "b1", tiers: [{ minQty: 1, unitPrice: 8_000 }] })], [promo({ value: 20 })])
    expect(q.unitPrice).toBe(8_000)
    expect(q.discount).toBe(0)
  })
  it("applies only one promotion per line (best for buyer) and respects the platform discount cap", () => {
    const q = quoteLine(ctx({ maxDiscountPct: 15 }), [], [promo({ id: "a", value: 10 }), promo({ id: "b", value: 40 })])
    expect(q.discounts.length).toBeLessThanOrEqual(1)
    expect(q.discount).toBeLessThanOrEqual(Math.round(q.lineSubtotal * 0.15))
  })
  it("flags quantities below MOQ", () => {
    const q = quoteLine(ctx({ quantity: 2, minOrderQty: 5 }), [], [])
    expect(q.moqMet).toBe(false)
  })
  it("distributes bulk offers pro-rata with no rounding loss", () => {
    const l1 = quoteLine(ctx({ productId: "p1", quantity: 3 }), [], [])
    const l2 = quoteLine(ctx({ productId: "p2", quantity: 7 }), [], [])
    const bulk = promo({ type: "bulk_order", value: 5, minOrderValue: 50_000 })
    const out = applyBulkOffers([l1, l2], [bulk], { at, buyerOrgId: "b1", buyerCategory: "pharmacy", maxDiscountPct: 100 })
    const total = out.reduce((s, l) => s + l.discount, 0)
    expect(total).toBe(Math.round((l1.lineSubtotal + l2.lineSubtotal) * 0.05))
  })
})

describe("commission rules", () => {
  const mk = (o: Record<string, unknown>) => new CommissionRule({ ruleKey: "k", name: "r", scope: "global", type: "percentage", value: 3, effectiveFrom: new Date("2026-01-01"), priority: 1, version: 1, ...o })
  it("seller-specific beats category beats global", () => {
    const rules = [mk({ scope: "global", value: 3 }), mk({ scope: "category", scopeRefId: "64b000000000000000000001", value: 4 }), mk({ scope: "seller", scopeRefId: "64b000000000000000000002", value: 2 })]
    expect(pickRule(rules, { sellerId: "64b000000000000000000002", categoryId: "64b000000000000000000001", at })?.value).toBe(2)
    expect(pickRule(rules, { sellerId: "64b0000000000000000000ff", categoryId: "64b000000000000000000001", at })?.value).toBe(4)
  })
  it("applies min and max fees", () => {
    expect(computeCommission(mk({ value: 1, minFee: 5_000 }), 100_000).commission).toBe(5_000)
    expect(computeCommission(mk({ value: 10, maxFee: 2_000 }), 100_000).commission).toBe(2_000)
  })
  it("superseded versions do not apply after their cutover", () => {
    const old = mk({ value: 5, supersededAt: new Date("2026-05-01") })
    const now = mk({ value: 3, version: 2, effectiveFrom: new Date("2026-05-01") })
    expect(pickRule([old, now], { sellerId: "x", at })?.value).toBe(3)
    expect(pickRule([old, now], { sellerId: "x", at: new Date("2026-04-01") })?.value).toBe(5)
  })
})
