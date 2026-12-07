import mongoose, { type ClientSession, type Types } from "mongoose"
import { pctOf } from "../../lib/money.js"
import { getSettings } from "../settings/settings.model.js"
import { CommissionRule, LedgerEntry } from "./finance.models.js"

export interface CommissionResult {
  rule: { id: string; name: string; version: number; rate: string }
  commission: number
  transactionFee: number
  explanation: string[]
}

type RuleDoc = InstanceType<typeof CommissionRule>

const inForce = (r: RuleDoc, at: Date) => !r.inactive && r.effectiveFrom <= at && (!r.effectiveTo || r.effectiveTo >= at) && (!r.supersededAt || r.supersededAt > at)
const SPECIFICITY: Record<string, number> = { seller: 4, category: 3, plan: 2, global: 1 }

/** Pure resolution over a candidate set (unit-testable). */
export function pickRule(rules: RuleDoc[], q: { sellerId: string; categoryId?: string; planId?: string; at: Date }) {
  return rules
    .filter((r) => inForce(r, q.at))
    .filter((r) => r.scope === "global" || (r.scope === "seller" && String(r.scopeRefId) === q.sellerId) || (r.scope === "category" && q.categoryId && String(r.scopeRefId) === q.categoryId) || (r.scope === "plan" && q.planId && String(r.scopeRefId) === q.planId))
    .sort((a, b) => SPECIFICITY[b.scope] - SPECIFICITY[a.scope] || b.priority - a.priority || b.version - a.version)[0]
}

export function computeCommission(rule: RuleDoc | undefined, base: number): CommissionResult {
  if (!rule) return { rule: { id: "none", name: "No commission rule", version: 0, rate: "0%" }, commission: 0, transactionFee: 0, explanation: ["No commission rule in force; nothing charged"] }
  const exp: string[] = [`Rule "${rule.name}" v${rule.version} (${rule.scope}${rule.scopeRefName ? `: ${rule.scopeRefName}` : ""}) applies`]
  let commission = rule.type === "percentage" ? pctOf(base, rule.value) : Math.round(rule.value * 100)
  exp.push(rule.type === "percentage" ? `${rule.value}% of ${base / 100}` : `Fixed ${rule.value}`)
  if (rule.minFee != null && commission < rule.minFee) { commission = rule.minFee; exp.push(`Raised to minimum fee ${rule.minFee / 100}`) }
  if (rule.maxFee != null && commission > rule.maxFee) { commission = rule.maxFee; exp.push(`Capped at maximum fee ${rule.maxFee / 100}`) }
  const tf = (rule.transactionFee?.percentage ? pctOf(base, rule.transactionFee.percentage) : 0) + (rule.transactionFee?.fixed ?? 0)
  if (tf) exp.push(`Transaction fee ${tf / 100}`)
  return { rule: { id: String(rule._id), name: rule.name, version: rule.version, rate: rule.type === "percentage" ? `${rule.value}%` : `fixed ${rule.value}` }, commission, transactionFee: tf, explanation: exp }
}

/** Rules in force candidates; load once and pass to commissionFor when pricing many lines (avoids N+1). */
export const loadCommissionRules = (at = new Date()) => CommissionRule.find({ inactive: false, effectiveFrom: { $lte: at } })

export async function commissionFor(q: { sellerId: string; categoryId?: string; planId?: string; base: number; at?: Date }, preloaded?: RuleDoc[]) {
  const at = q.at ?? new Date()
  const rules = preloaded ?? (await loadCommissionRules(at))
  return computeCommission(pickRule(rules, { ...q, at }), q.base)
}

/**
 * Posts seller-payable ledger entries for a delivered sub-order: +sale, −commission, −fee per line.
 * Funds become available after the payout hold (covers the return window). Idempotent per sub-order.
 */
export async function postDeliveryLedger(so: { _id: Types.ObjectId; sellerOrgId: Types.ObjectId; number: string; shipping?: number; items: { total: number; tax: number; product?: { categoryId?: Types.ObjectId | null } | null }[]; deliveredAt?: Date | null }, planId: string | undefined, session: ClientSession) {
  const exists = await LedgerEntry.exists({ sellerOrderId: so._id, type: "sale" }).session(session)
  if (exists) return
  const settings = await getSettings()
  const availableAt = new Date((so.deliveredAt ?? new Date()).getTime() + (settings.commission?.payoutHoldDays ?? 7) * 864e5)
  const entries: Record<string, unknown>[] = []
  const rules = await loadCommissionRules(so.deliveredAt ?? new Date())
  for (const item of so.items) {
    const base = item.total - item.tax
    const c = await commissionFor({ sellerId: String(so.sellerOrgId), categoryId: item.product?.categoryId ? String(item.product.categoryId) : undefined, planId, base, at: so.deliveredAt ?? new Date() }, rules)
    entries.push({ sellerOrgId: so.sellerOrgId, type: "sale", amount: item.total, sellerOrderId: so._id, refId: so.number, availableAt, memo: "Delivered goods" })
    if (c.commission) entries.push({ sellerOrgId: so.sellerOrgId, type: "commission", amount: -c.commission, sellerOrderId: so._id, refId: so.number, availableAt, commissionRule: c.rule })
    if (c.transactionFee) entries.push({ sellerOrgId: so.sellerOrgId, type: "transaction_fee", amount: -c.transactionFee, sellerOrderId: so._id, refId: so.number, availableAt, commissionRule: c.rule })
  }
  // Shipping charged to the buyer is passed through to the seller (no commission on shipping).
  if (so.shipping) entries.push({ sellerOrgId: so.sellerOrgId, type: "sale", amount: so.shipping, sellerOrderId: so._id, refId: so.number, availableAt, memo: "Shipping" })
  await LedgerEntry.insertMany(entries, { session })
}

/** Seller balance derived from the immutable ledger. */
export async function sellerBalance(sellerOrgId: string | Types.ObjectId) {
  const now = new Date()
  const rows = await LedgerEntry.aggregate([
    { $match: { sellerOrgId: typeof sellerOrgId === "string" ? new mongoose.Types.ObjectId(sellerOrgId) : sellerOrgId } },
    { $group: {
      _id: null,
      available: { $sum: { $cond: [{ $and: [{ $lte: ["$availableAt", now] }, { $not: ["$settlementId"] }] }, "$amount", 0] } },
      pending: { $sum: { $cond: [{ $gt: ["$availableAt", now] }, "$amount", 0] } },
      lifetimeGross: { $sum: { $cond: [{ $eq: ["$type", "sale"] }, "$amount", 0] } },
      lifetimeCommission: { $sum: { $cond: [{ $eq: ["$type", "commission"] }, { $multiply: ["$amount", -1] }, 0] } },
    } },
  ])
  return rows[0] ?? { available: 0, pending: 0, lifetimeGross: 0, lifetimeCommission: 0 }
}

/** Balances for many sellers in ONE aggregation (admin balances page). */
export async function sellerBalances(sellerOrgIds: (string | Types.ObjectId)[]) {
  const now = new Date()
  const ids = sellerOrgIds.map((id) => (typeof id === "string" ? new mongoose.Types.ObjectId(id) : id))
  const rows = ids.length ? await LedgerEntry.aggregate([
    { $match: { sellerOrgId: { $in: ids } } },
    { $group: {
      _id: "$sellerOrgId",
      available: { $sum: { $cond: [{ $and: [{ $lte: ["$availableAt", now] }, { $not: ["$settlementId"] }] }, "$amount", 0] } },
      pending: { $sum: { $cond: [{ $gt: ["$availableAt", now] }, "$amount", 0] } },
      lifetimeGross: { $sum: { $cond: [{ $eq: ["$type", "sale"] }, "$amount", 0] } },
      lifetimeCommission: { $sum: { $cond: [{ $eq: ["$type", "commission"] }, { $multiply: ["$amount", -1] }, 0] } },
    } },
  ]) : []
  return new Map(rows.map((r: { _id: Types.ObjectId; available: number; pending: number; lifetimeGross: number; lifetimeCommission: number }) => [String(r._id), r]))
}
