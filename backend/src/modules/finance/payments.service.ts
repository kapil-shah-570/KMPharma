import type { ClientSession, Types } from "mongoose"
import { env } from "../../config/env.js"
import { esewaForm, esewaVerifyCallback, gw, khaltiInitiate } from "../../integrations/gateways.js"
import { randomToken } from "../../lib/crypto.js"
import { AppError, invalidState, notFound } from "../../lib/errors.js"
import { logger } from "../../lib/logger.js"
import { toMajor } from "../../lib/money.js"
import { withTransaction } from "../../lib/mongo.js"
import { actorOf, type Ctx } from "../../middleware/context.js"
import { appendAudit } from "../audit/audit.model.js"
import { nextNumber } from "../common/counter.model.js"
import { assertOwnFiles, shareFiles } from "../files/files.service.js"
import { Organization } from "../identity/models.js"
import { notifyOrg } from "../notifications/notify.js"
import { CheckoutSession, Order, OrderEvent, SellerOrder } from "../orders/order.models.js"
import { billPaidOrders, sendBill } from "./billing.service.js"
import { CreditAccount, GatewayEvent, Invoice, LedgerEntry, Payment, Refund } from "./finance.models.js"

type Pay = InstanceType<typeof Payment>
const SYSTEM = { id: "system", name: "Payment gateway", type: "system" as const }
const base = () => env.PAYMENT_RETURN_BASE_URL.replace(/\/return$/, "")
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

/* ------------------------------- Browser hand-off ------------------------------- */
export async function startGateway(provider: "esewa" | "khalti", token: string): Promise<{ html?: string; redirect?: string }> {
  const p = await Payment.findOne({ startToken: token, gateway: provider }).select("+startToken")
  if (!p) throw notFound("Payment")
  if (p.status !== "pending") return { redirect: await resultUrl(p) }
  if (provider === "esewa") {
    const { action, fields } = esewaForm({ reference: p.reference, amountMinor: p.amount, successUrl: `${env.PAYMENT_RETURN_BASE_URL}/esewa`, failureUrl: `${env.PAYMENT_RETURN_BASE_URL}/esewa/failure?ref=${encodeURIComponent(p.reference)}` })
    const inputs = Object.entries(fields).map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`).join("")
    return { html: `<!doctype html><html><head><meta charset="utf-8"><title>Redirecting to eSewa</title></head><body><form id="f" method="POST" action="${esc(action)}">${inputs}<noscript><button>Continue to eSewa</button></noscript></form><script>document.getElementById("f").submit()</script></body></html>` }
  }
  const buyer = await Organization.findById(p.buyerOrgId).select("legalName email phone")
  const { pidx, paymentUrl } = await gw.khaltiInitiate({ reference: p.reference, amountMinor: p.amount, returnUrl: `${env.PAYMENT_RETURN_BASE_URL}/khalti`, websiteUrl: env.BUYER_APP_URL, name: `KM Pharma ${p.reference}`, customer: { name: buyer?.legalName ?? "Buyer", email: buyer?.email, phone: buyer?.phone } })
  p.raw = { ...(p.raw as object), pidx }
  p.markModified("raw")
  await p.save()
  return { redirect: paymentUrl }
}
void khaltiInitiate

async function resultUrl(p: Pay) {
  if (p.checkoutId) return `${env.BUYER_APP_URL}/checkout/success?checkout=${p.checkoutId}`
  if (p.invoiceId) return `${env.BUYER_APP_URL}/account/finance/invoices/${p.invoiceId}?payment=${p.status}`
  return `${env.BUYER_APP_URL}/account/finance/payments`
}

/* ------------------------------- Gateway returns (never trust the redirect alone) ------------------------------- */
export async function esewaReturn(data: string | undefined) {
  const cb = data ? esewaVerifyCallback(data) : null
  if (!cb) throw new AppError("PAYMENT_FAILED", "Invalid payment response")
  const p = await Payment.findOne({ reference: cb.transaction_uuid, gateway: "esewa" })
  if (!p) throw notFound("Payment")
  if (p.status === "pending") {
    // Server-side status check with the amount WE stored, not the callback's amount.
    const st = await gw.esewaStatus(p.reference, p.amount)
    if (st.status === "COMPLETE") await settle(p._id, "esewa", st.refId ?? cb.transaction_code, { callback: cb, status: st.raw })
    else if (["CANCELED", "NOT_FOUND", "FULL_REFUND"].includes(st.status)) await markFailed(p._id, `eSewa status ${st.status}`)
    // PENDING/AMBIENT: leave pending; reconciliation job will re-check.
  }
  return resultUrl((await Payment.findById(p._id))!)
}

export async function esewaFailure(ref: string | undefined) {
  const p = ref ? await Payment.findOne({ reference: ref, gateway: "esewa" }) : null
  if (!p) return `${env.BUYER_APP_URL}/account/orders`
  if (p.status === "pending") {
    // Confirm with eSewa before failing: a user can land here even after paying.
    const st = await gw.esewaStatus(p.reference, p.amount).catch(() => ({ status: "UNKNOWN", refId: undefined, raw: null }))
    if (st.status === "COMPLETE") await settle(p._id, "esewa", st.refId ?? p.reference, { status: st.raw })
    else if (st.status !== "PENDING") await markFailed(p._id, "Cancelled or failed at eSewa")
  }
  return resultUrl((await Payment.findById(p._id))!)
}

export async function khaltiReturn(q: { pidx?: string; purchase_order_id?: string }) {
  if (!q.pidx || !q.purchase_order_id) throw new AppError("PAYMENT_FAILED", "Invalid payment response")
  const p = await Payment.findOne({ reference: q.purchase_order_id, gateway: "khalti" })
  if (!p) throw notFound("Payment")
  if ((p.raw as { pidx?: string } | undefined)?.pidx !== q.pidx) throw new AppError("PAYMENT_FAILED", "Payment does not match")
  if (p.status === "pending") {
    const st = await gw.khaltiLookup(q.pidx)
    if (st.status === "Completed" && st.totalAmount === p.amount) await settle(p._id, "khalti", st.transactionId ?? q.pidx, { lookup: st.raw })
    else if (st.status === "Completed") { logger.error({ ref: p.reference, got: st.totalAmount, want: p.amount }, "khalti amount mismatch"); await flagMismatch(p._id, st.raw) }
    else if (["User canceled", "Expired", "Refunded"].includes(st.status)) await markFailed(p._id, `Khalti status ${st.status}`)
  }
  return resultUrl((await Payment.findById(p._id))!)
}

/** Re-verifies a pending gateway payment (reconciliation job / admin action). */
export async function reverify(paymentId: string | Types.ObjectId) {
  const p = await Payment.findById(paymentId)
  if (!p || p.status !== "pending") return p?.status
  if (p.gateway === "esewa") {
    const st = await gw.esewaStatus(p.reference, p.amount)
    if (st.status === "COMPLETE") await settle(p._id, "esewa", st.refId ?? p.reference, { status: st.raw })
  } else if (p.gateway === "khalti") {
    const pidx = (p.raw as { pidx?: string } | undefined)?.pidx
    if (pidx) {
      const st = await gw.khaltiLookup(pidx)
      if (st.status === "Completed" && st.totalAmount === p.amount) await settle(p._id, "khalti", st.transactionId ?? pidx, { lookup: st.raw })
    }
  }
  return (await Payment.findById(p._id))?.status
}

async function flagMismatch(id: Types.ObjectId, raw: unknown) {
  await Payment.updateOne({ _id: id, status: "pending" }, { $set: { status: "disputed", failureReason: "Amount mismatch with gateway", raw } })
}

async function markFailed(id: Types.ObjectId, reason: string) {
  await Payment.updateOne({ _id: id, status: "pending" }, { $set: { status: "failed", failureReason: reason } })
}

/**
 * Applies a verified payment exactly once: dedupe on (gateway, gatewayRef), then a conditional
 * pending→success flip. Updates sub-orders, master order and invoices in one transaction.
 */
export async function settle(paymentId: Types.ObjectId, gateway: string, gatewayRef: string, raw: unknown, actor: { id: string; name: string; type: "system" | "seller" | "admin" } = SYSTEM) {
  let applied: { type: string; invoiceId?: string } | null = null
  const sellers = await withTransaction(async (s) => {
    try { await GatewayEvent.create([{ gateway, eventId: gatewayRef }], { session: s }) } catch (e) {
      if ((e as { code?: number }).code === 11000) return [] // duplicate callback/webhook
      throw e
    }
    const p = await Payment.findOneAndUpdate({ _id: paymentId, status: { $in: ["pending", "awaiting_verification"] } }, { $set: { status: "success", gatewayRef, verifiedAt: new Date(), raw } }, { session: s, new: true })
    if (!p) return []
    applied = { type: p.type, invoiceId: p.invoiceId ? String(p.invoiceId) : undefined }
    await applyPayment(p, s)
    await appendAudit({ actor, action: "payment.verified", entity: { type: "payment", id: String(p._id), label: p.reference }, changes: [{ field: "status", from: "pending", to: "success" }, { field: "amount", from: null, to: p.amount / 100 }] }, s)
    return p.sellerOrderIds.map(String)
  })
  for (const id of sellers) {
    const so = await SellerOrder.findById(id).select("sellerOrgId number")
    if (so) await notifyOrg(String(so.sellerOrgId), { event: "payment.received", title: `Payment received for ${so.number}`, body: "The buyer's payment has been verified. You can ship this order.", link: `/orders/${so._id}` }, "orders:read").catch(() => undefined)
  }
  // Automatic bill: the tax invoice is issued and emailed (PDF) + texted to the buyer once money is confirmed.
  const done = applied as { type: string; invoiceId?: string } | null
  if (done?.type === "order_payment") await billPaidOrders(sellers).catch((e) => logger.warn({ err: e }, "automatic billing failed"))
  if (done?.type === "invoice_payment" && done.invoiceId) {
    const inv = await Invoice.findById(done.invoiceId).select("status")
    if (inv?.status === "paid") { await Invoice.updateOne({ _id: done.invoiceId }, { $unset: { emailedAt: 1 } }); await sendBill(done.invoiceId, "receipt") }
  }
}

async function applyPayment(p: Pay, s: ClientSession) {
  if (p.type === "order_payment") {
    await SellerOrder.updateMany({ _id: { $in: p.sellerOrderIds } }, { $set: { paymentStatus: "paid" } }, { session: s })
    for (const id of p.sellerOrderIds) await OrderEvent.create([{ sellerOrderId: id, orderId: p.orderId, status: "payment_verified", note: `Payment ${p.reference} verified`, actor: { name: "Payments", side: "system" } }], { session: s })
    const sos = await SellerOrder.find({ orderId: p.orderId }).select("paymentStatus").session(s)
    const allPaid = sos.every((x) => ["paid", "credit"].includes(x.paymentStatus))
    await Order.updateOne({ _id: p.orderId }, { paymentStatus: allPaid ? "paid" : "partially_paid" }, { session: s })
    await Invoice.updateMany({ sellerOrderId: { $in: p.sellerOrderIds } }, [{ $set: { paid: "$total", status: "paid" } }], { session: s })
  }
  if (p.type === "invoice_payment" && p.invoiceId) {
    const inv = await Invoice.findById(p.invoiceId).session(s)
    if (!inv) return
    inv.paid = Math.min(inv.total, inv.paid + p.amount)
    inv.status = inv.paid + inv.credited >= inv.total ? "paid" : "partially_paid"
    await inv.save({ session: s })
    const so = await SellerOrder.findById(inv.sellerOrderId).session(s)
    if (so) {
      so.paymentStatus = inv.status === "paid" ? "paid" : "partially_paid"
      await so.save({ session: s })
      // Paying a credit invoice restores the trade-credit line.
      if (so.creditUsed) await CreditAccount.updateOne({ sellerOrgId: so.sellerOrgId, buyerOrgId: so.buyerOrgId, used: { $gte: p.amount } }, { $inc: { used: -p.amount } }, { session: s })
    }
  }
}

/* ------------------------------- Buyer invoice payment ------------------------------- */
export async function payInvoice(ctx: Ctx, invoiceId: string, body: { method: "gateway" | "bank_transfer" | "cheque"; provider?: "esewa" | "khalti"; amount?: number; reference?: string; proofFileId?: string }) {
  const inv = await Invoice.findOne({ _id: invoiceId, buyerOrgId: ctx.orgId })
  if (!inv) throw notFound("Invoice")
  const balance = inv.total - inv.paid - inv.credited
  if (balance <= 0 || inv.status === "void") throw invalidState("This invoice has no outstanding balance")
  const amount = body.amount ?? balance
  if (amount <= 0 || amount > balance) throw new AppError("VALIDATION_ERROR", `Amount must be between 0 and ${balance / 100}`)
  if (body.proofFileId) await assertOwnFiles(ctx, [body.proofFileId])
  if (body.method === "gateway" && !body.provider) throw new AppError("VALIDATION_ERROR", "Choose a payment provider")
  const startToken = body.method === "gateway" ? randomToken(24) : undefined
  const p = await Payment.create({
    reference: await nextNumber("PAY"), startToken, gateway: body.method === "gateway" ? body.provider : body.method, type: "invoice_payment",
    buyerOrgId: ctx.orgId, sellerOrgId: inv.sellerOrgId, invoiceId: inv._id, sellerOrderIds: [inv.sellerOrderId], amount,
    status: body.method === "gateway" ? "pending" : "awaiting_verification", method: body.reference, proofFileId: body.proofFileId, createdBy: { id: ctx.userId, name: ctx.name },
  })
  if (body.proofFileId) await shareFiles([body.proofFileId], String(inv.sellerOrgId), ctx.orgId)
  if (body.method !== "gateway") await notifyOrg(String(inv.sellerOrgId), { event: "payment.received", title: `Payment submitted for ${inv.number}`, body: `NPR ${amount / 100} via ${body.method.replace("_", " ")}. Verify receipt.`, link: `/finance/payments` }, "finance:read").catch(() => undefined)
  return { id: String(p._id), reference: p.reference, status: p.status, amount: toMajor(amount), redirectUrl: startToken ? `${base()}/${body.provider}/start/${startToken}` : undefined }
}

/** Seller verifies an offline payment (bank transfer/cheque/COD collection). Maker-checker is the buyer→seller pair. */
export async function verifyOfflinePayment(ctx: Ctx, paymentId: string, decision: "approve" | "reject", note?: string): Promise<{ id: string; status: string }> {
  const p = await Payment.findOne({ _id: paymentId, $or: [{ sellerOrgId: ctx.orgId }, { sellerOrderIds: { $in: await SellerOrder.find({ sellerOrgId: ctx.orgId }).distinct("_id") } }] })
  if (!p) throw notFound("Payment")
  if (!["awaiting_verification", "pending"].includes(p.status) || ["esewa", "khalti", "connectips"].includes(p.gateway)) throw invalidState("Only pending offline payments can be verified here")
  // A seller may only confirm money owed to itself. Older offline payments could cover several suppliers' orders:
  // split this seller's share into its own payment so the other suppliers' orders are untouched.
  const mine = await SellerOrder.find({ _id: { $in: p.sellerOrderIds }, sellerOrgId: ctx.orgId }).select("total")
  if (mine.length < p.sellerOrderIds.length) {
    if (!mine.length) throw notFound("Payment")
    const share = mine.reduce((a, so) => a + so.total, 0)
    const split = await withTransaction(async (s) => {
      const upd = await Payment.updateOne({ _id: p._id, status: p.status }, { $pull: { sellerOrderIds: { $in: mine.map((so) => so._id) } }, $inc: { amount: -share } }, { session: s })
      if (!upd.modifiedCount) throw invalidState("Payment changed; refresh and retry")
      const [own] = await Payment.create([{ reference: await nextNumber("PAY", s), gateway: p.gateway, type: p.type, buyerOrgId: p.buyerOrgId, sellerOrgId: ctx.orgId, orderId: p.orderId, sellerOrderIds: mine.map((so) => so._id), checkoutId: p.checkoutId, amount: share, status: p.status, method: p.method, proofFileId: p.proofFileId, createdBy: p.createdBy }], { session: s })
      return own
    })
    return verifyOfflinePayment(ctx, String(split._id), decision, note)
  }
  if (decision === "reject") {
    await Payment.updateOne({ _id: p._id, status: p.status }, { $set: { status: "failed", failureReason: note ?? "Rejected by supplier" } })
    await appendAudit({ actor: actorOf(ctx), action: "payment.rejected", entity: { type: "payment", id: String(p._id), label: p.reference }, reason: note, ip: ctx.ip })
    return { id: String(p._id), status: "failed" }
  }
  await settle(p._id, p.gateway, `manual:${p.reference}`, { note }, { id: ctx.userId, name: ctx.name, type: "seller" })
  return { id: String(p._id), status: "success" }
}

/* ------------------------------- Refunds ------------------------------- */
/**
 * Completes an approved refund after the money was returned (gateway portal or bank transfer).
 * Posts a negative ledger entry if the sale was already credited to the seller.
 */
export async function completeRefund(actor: { id: string; name: string; type: "admin" | "seller" }, refundId: string, body: { gatewayRef: string }, scope: Record<string, unknown> = {}) {
  return withTransaction(async (s) => {
    const r = await Refund.findOneAndUpdate({ _id: refundId, ...scope, status: { $in: ["approved", "processing"] } }, { $set: { status: "completed", gatewayRef: body.gatewayRef } }, { session: s, new: true })
    if (!r) throw invalidState("Refund is not awaiting completion")
    const so = await SellerOrder.findById(r.sellerOrderId).session(s)
    if (so) {
      const refunded = await Refund.aggregate([{ $match: { sellerOrderId: so._id, status: "completed" } }, { $group: { _id: null, t: { $sum: "$amount" } } }]).session(s)
      so.paymentStatus = (refunded[0]?.t ?? 0) >= so.total ? "refunded" : so.paymentStatus
      await so.save({ session: s })
      const saleBooked = await LedgerEntry.exists({ sellerOrderId: so._id, type: "sale" }).session(s)
      if (saleBooked) await LedgerEntry.create([{ sellerOrgId: so.sellerOrgId, type: "refund", amount: -r.amount, sellerOrderId: so._id, refId: r.reference, availableAt: new Date(), memo: r.reason }], { session: s })
      if (so.invoiceId) await Invoice.updateOne({ _id: so.invoiceId }, { $inc: { credited: r.amount } }, { session: s })
    }
    if (r.paymentId) {
      const p = await Payment.findById(r.paymentId).session(s)
      const done = await Refund.aggregate([{ $match: { paymentId: r.paymentId, status: "completed" } }, { $group: { _id: null, t: { $sum: "$amount" } } }]).session(s)
      if (p && (done[0]?.t ?? 0) >= p.amount) { p.status = "refunded"; await p.save({ session: s }) }
    }
    await appendAudit({ actor, action: "refund.completed", entity: { type: "refund", id: String(r._id), label: r.reference }, changes: [{ field: "amount", from: null, to: r.amount / 100 }] }, s)
    return r
  })
}

export async function checkoutResult(ctx: Ctx, checkoutId: string) {
  const c = await CheckoutSession.findOne({ _id: checkoutId, buyerOrgId: ctx.orgId })
  if (!c?.result) throw notFound("Checkout")
  const r = c.result as { status: string; orders: { id: string; status: string }[] }
  const sos = await SellerOrder.find({ _id: { $in: r.orders.map((o) => o.id) } }).select("status paymentStatus")
  const by = new Map(sos.map((s) => [String(s._id), s]))
  const orders = r.orders.map((o) => ({ ...o, status: by.get(o.id)?.status ?? o.status }))
  let status = r.status
  if (status === "awaiting_payment" && sos.every((s) => ["paid", "credit"].includes(s.paymentStatus))) status = "placed"
  if (status === "awaiting_payment" && sos.length && sos.every((s) => s.status === "cancelled")) status = "cancelled"
  if (status === "pending_approval" && !sos.some((s) => s.status === "pending_approval")) status = sos.every((s) => s.status === "cancelled") ? "cancelled" : "placed"
  return { ...c.result, status, orders }
}
