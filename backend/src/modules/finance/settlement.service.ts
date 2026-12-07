import type { Types } from "mongoose"
import { AppError, forbidden, invalidState, notFound } from "../../lib/errors.js"

import { withTransaction } from "../../lib/mongo.js"
import { redis } from "../../lib/redis.js"
import { actorOf, type Ctx } from "../../middleware/context.js"
import { appendAudit } from "../audit/audit.model.js"
import { nextNumber } from "../common/counter.model.js"
import { Organization } from "../identity/models.js"
import { notifyOrg } from "../notifications/notify.js"
import { getSettings } from "../settings/settings.model.js"
import { Adjustment, LedgerEntry, Settlement } from "./finance.models.js"

const SYSTEM = { id: "system", name: "Settlement scheduler" }

/** Admin balance hold (Finance → Balances → Hold): while set, no payout to this seller may be approved or paid. */
const payoutHold = (sellerOrgId: unknown) => redis.get(`payout:hold:${String(sellerOrgId)}`)
async function assertNoPayoutHold(sellerOrgId: unknown) {
  const reason = await payoutHold(sellerOrgId)
  if (reason) throw invalidState(`Payouts to this seller are on hold: ${reason}`)
}

/**
 * Builds draft settlements from available, unsettled ledger entries up to `periodEnd`.
 * Entries are linked atomically (settlementId set once) so no entry is paid twice.
 */
export async function generateSettlements(periodEnd = new Date(), preparedBy = SYSTEM) {
  const settings = await getSettings()
  const minPayout = settings.commission?.minPayout ?? 100_000
  const tdsPct = settings.tax?.tdsOnPayoutPct ?? 0
  const sellers = await LedgerEntry.distinct("sellerOrgId", { settlementId: null, availableAt: { $lte: periodEnd } })
  const created: string[] = []
  for (const sellerOrgId of sellers as Types.ObjectId[]) {
    const id = await withTransaction(async (s) => {
      const entries = await LedgerEntry.find({ sellerOrgId, settlementId: null, availableAt: { $lte: periodEnd } }).session(s)
      const by = (t: string) => entries.filter((e) => e.type === t).reduce((a, e) => a + e.amount, 0)
      const gross = by("sale"), commission = -by("commission"), fees = -by("transaction_fee") - by("subscription_fee"), refunds = -by("refund"), adjustments = by("adjustment")
      const preTax = entries.reduce((a, e) => a + e.amount, 0)
      // TDS withheld on platform commission (deducted from the payout is NOT done; seller is paid net of commission).
      const tax = Math.round((commission * tdsPct) / 100)
      const net = preTax
      if (net < minPayout) return null
      const periodStart = entries.reduce((d, e) => (e.createdAt < d ? e.createdAt : d), periodEnd)
      const hold = await payoutHold(sellerOrgId)
      const [st] = await Settlement.create([{ number: await nextNumber("STL", s), sellerOrgId, periodStart, periodEnd, gross, commission, fees, refunds, adjustments, tax, netPayout: net, status: hold ? "on_hold" : "pending_approval", holdReason: hold ?? undefined, preparedBy }], { session: s })
      const upd = await LedgerEntry.updateMany({ _id: { $in: entries.map((e) => e._id) }, settlementId: null }, { $set: { settlementId: st._id } }, { session: s })
      if (upd.modifiedCount !== entries.length) throw new AppError("CONFLICT", "Ledger changed while settling; retry")
      await appendAudit({ actor: { ...preparedBy, type: "system" }, action: "settlement.prepared", entity: { type: "settlement", id: String(st._id), label: st.number }, changes: [{ field: "netPayout", from: null, to: net / 100 }] }, s)
      return String(st._id)
    })
    if (id) created.push(id)
  }
  return created
}

async function load(id: string) {
  const st = await Settlement.findById(id)
  if (!st) throw notFound("Settlement")
  return st
}

/** Maker-checker: the approver can never be the preparer. Requires step-up (enforced at the route). */
export async function approveSettlement(ctx: Ctx, id: string, decision: "approve" | "reject", comment?: string) {
  const st = await load(id)
  if (st.status !== "pending_approval") throw invalidState(`Settlement is ${st.status}`)
  if (st.preparedBy?.id === ctx.userId) throw forbidden("You prepared this settlement; another administrator must approve it")
  const seller = await Organization.findById(st.sellerOrgId).select("payoutAccount status legalName")
  if (decision === "approve" && !seller?.payoutAccount?.verified) throw invalidState("Seller payout account is not verified")
  if (decision === "approve") await assertNoPayoutHold(st.sellerOrgId)
  await withTransaction(async (s) => {
    // Rejection returns the settlement to the preparer as a draft (the UI's "Return"); it can be corrected and resubmitted.
    const next = decision === "approve" ? "approved" : "draft"
    const upd = await Settlement.updateOne({ _id: st._id, status: "pending_approval" }, { $set: { status: next }, $push: { approvals: { approver: { id: ctx.userId, name: ctx.name }, decision, comment, at: new Date() } } }, { session: s })
    if (!upd.modifiedCount) throw invalidState("Settlement changed; refresh and retry")
    await appendAudit({ actor: actorOf(ctx), action: `settlement.${decision}d`, entity: { type: "settlement", id, label: st.number }, reason: comment, stepUp: true, ip: ctx.ip }, s)
  })
  return Settlement.findById(id)
}

export async function recordTransfer(ctx: Ctx, id: string, body: { bank: string; reference: string; amount: number; transferredAt: Date; proofFileId?: string }) {
  const st = await load(id)
  if (!["approved", "processing"].includes(st.status)) throw invalidState("Only approved settlements can be paid")
  if (body.amount !== st.netPayout) throw new AppError("VALIDATION_ERROR", `Transfer amount must equal the net payout (${st.netPayout / 100})`)
  await assertNoPayoutHold(st.sellerOrgId)
  await withTransaction(async (s) => {
    const upd = await Settlement.updateOne({ _id: st._id, status: { $in: ["approved", "processing"] } }, { $set: { status: "paid", bankTransfer: { ...body, recordedBy: { id: ctx.userId, name: ctx.name } } } }, { session: s })
    if (!upd.modifiedCount) throw invalidState("Settlement changed; refresh and retry")
    await LedgerEntry.create([{ sellerOrgId: st.sellerOrgId, type: "payout", amount: -st.netPayout, settlementId: st._id, refId: st.number, memo: `Bank transfer ${body.reference}`, availableAt: new Date() }], { session: s })
    await appendAudit({ actor: actorOf(ctx), action: "settlement.paid", entity: { type: "settlement", id, label: st.number }, changes: [{ field: "bankReference", from: null, to: body.reference }], stepUp: true, ip: ctx.ip }, s)
  })
  await notifyOrg(String(st.sellerOrgId), { event: "payment.received", title: `Payout ${st.number} sent`, body: `NPR ${st.netPayout / 100} transferred (ref ${body.reference}).`, link: `/finance/settlements/${st._id}` }, "finance:read").catch(() => undefined)
  return Settlement.findById(id)
}

export async function holdSettlement(ctx: Ctx, id: string, hold: boolean, reason: string) {
  const st = await load(id)
  const from = hold ? ["pending_approval", "approved"] : ["on_hold"]
  if (!from.includes(st.status)) throw invalidState(`Cannot ${hold ? "hold" : "release"} a ${st.status} settlement`)
  if (!hold) await assertNoPayoutHold(st.sellerOrgId)
  st.status = hold ? "on_hold" : "pending_approval"
  st.holdReason = hold ? reason : undefined
  await st.save()
  await appendAudit({ actor: actorOf(ctx), action: hold ? "settlement.held" : "settlement.released", entity: { type: "settlement", id, label: st.number }, reason, ip: ctx.ip })
  return st
}

/* ------------------------------- Adjustments (maker-checker) ------------------------------- */
export async function createAdjustment(ctx: Ctx, body: { sellerOrgId: string; amount: number; direction: "credit" | "debit"; reason: string; target?: { type: "settlement" | "payment" | "invoice" | "seller_balance"; id?: string; label?: string } }) {
  const seller = await Organization.findOne({ _id: body.sellerOrgId, kind: "seller" })
  if (!seller) throw notFound("Seller")
  const adj = await Adjustment.create({ number: await nextNumber("ADJ"), sellerOrgId: seller._id, amount: body.amount, direction: body.direction, reason: body.reason, target: body.target ?? { type: "seller_balance", id: String(seller._id), label: seller.legalName }, createdBy: { id: ctx.userId, name: ctx.name } })
  await appendAudit({ actor: actorOf(ctx), action: "adjustment.created", entity: { type: "adjustment", id: String(adj._id), label: adj.number }, reason: body.reason, changes: [{ field: "amount", from: null, to: (body.direction === "debit" ? -1 : 1) * body.amount / 100 }], ip: ctx.ip })
  return adj
}

export async function decideAdjustment(ctx: Ctx, id: string, decision: "approve" | "reject", comment?: string) {
  const adj = await Adjustment.findById(id)
  if (!adj) throw notFound("Adjustment")
  if (adj.status !== "pending_approval") throw invalidState(`Adjustment is ${adj.status}`)
  if (adj.createdBy?.id === ctx.userId) throw forbidden("You created this adjustment; another administrator must approve it")
  await withTransaction(async (s) => {
    const next = decision === "approve" ? "posted" : "rejected"
    const upd = await Adjustment.updateOne({ _id: adj._id, status: "pending_approval" }, { $set: { status: next, approvedBy: { id: ctx.userId, name: ctx.name }, decisionComment: comment } }, { session: s })
    if (!upd.modifiedCount) throw invalidState("Adjustment changed; refresh and retry")
    if (decision === "approve") await LedgerEntry.create([{ sellerOrgId: adj.sellerOrgId, type: "adjustment", amount: adj.direction === "debit" ? -adj.amount : adj.amount, refId: adj.number, memo: adj.reason, availableAt: new Date() }], { session: s })
    await appendAudit({ actor: actorOf(ctx), action: `adjustment.${decision}d`, entity: { type: "adjustment", id, label: adj.number }, reason: comment, stepUp: true, ip: ctx.ip }, s)
  })
  return Adjustment.findById(id)
}

