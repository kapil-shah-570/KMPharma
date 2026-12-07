import { enqueue, registerInline } from "../../jobs/queues.js"
import { sendMail } from "../../integrations/mailer.js"
import { logger } from "../../lib/logger.js"
import { withTransaction } from "../../lib/mongo.js"
import { invoicePdfBuffer } from "../documents/pdf.js"
import { Member, Organization, User } from "../identity/models.js"
import { notifyOrg } from "../notifications/notify.js"
import { SellerOrder } from "../orders/order.models.js"
import { issueInvoice } from "../orders/order.service.js"
import { Invoice } from "./finance.models.js"

/**
 * Automatic billing.
 *  - billPaidOrders: once a payment is verified, every paid sub-order gets its tax invoice (idempotent: one per order).
 *  - The bill is then delivered by a queued "documents:invoice-email" job: PDF attached to an email to the buyer's
 *    billing contacts, an SMS to the buyer's phone(s), and an in-app notification. Retries never double-send
 *    (Invoice.emailedAt).
 */
export type BillReason = "payment" | "receipt" | "issued"

export async function billPaidOrders(sellerOrderIds: string[]) {
  for (const id of sellerOrderIds) {
    const invoiceId = await withTransaction(async (s) => {
      const so = await SellerOrder.findById(id).session(s)
      if (!so || ["cancelled", "rejected"].includes(so.status)) return null
      const inv = await issueInvoice(so, s)
      await so.save({ session: s })
      return inv ? String(inv._id) : null
    })
    if (invoiceId) await sendBill(invoiceId, "payment")
  }
}

/** Queue the bill email + SMS for an invoice (runs in the worker; inline in tests). */
export const sendBill = (invoiceId: string, reason: BillReason) =>
  enqueue("documents", "invoice-email", { invoiceId, reason }).catch((e) => logger.warn({ err: e, invoiceId }, "could not queue bill email"))

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
const npr = (minor?: number | null) => `NPR ${((minor ?? 0) / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

/** Buyer org contacts who should receive bills: the org's official email/phone plus active owners and finance users. */
async function billingContacts(buyerOrgId: unknown) {
  const org = await Organization.findById(buyerOrgId).select("legalName email phone").lean()
  const members = await Member.find({ orgId: buyerOrgId, $or: [{ role: "owner" }, { permissions: "finance:read" }] }).select("userId").lean()
  const users = await User.find({ _id: { $in: members.map((m) => m.userId) }, status: "active" }).select("email phone phoneVerified").lean()
  const emails = [...new Set([org?.email, ...users.map((u) => u.email)].filter(Boolean).map((e) => String(e).toLowerCase()))]
  const phones = [...new Set([org?.phone, ...users.filter((u) => u.phoneVerified).map((u) => u.phone)].filter(Boolean).map(String))]
  return { org, emails, phones }
}

export async function deliverBill(d: { invoiceId: string; reason: BillReason }) {
  const inv = await Invoice.findById(d.invoiceId)
  if (!inv || inv.status === "void" || inv.emailedAt) return { skipped: true }
  const [{ org: buyer, emails, phones }, seller] = await Promise.all([billingContacts(inv.buyerOrgId), Organization.findById(inv.sellerOrgId).select("legalName").lean()])
  const paid = inv.paid >= inv.total
  const headline = paid ? `Payment received: ${npr(inv.paid)}` : `Amount due: ${npr(inv.total - inv.paid - inv.credited)} by ${inv.dueAt.toISOString().slice(0, 10)}`
  const subject = `${paid ? "Paid invoice" : "Invoice"} ${inv.number} · order ${inv.orderNumber} · ${seller?.legalName ?? "KM Pharma"}`
  const rows = inv.lines.map((l) => `<tr><td style="padding:6px 8px;border-bottom:1px solid #eee">${esc(l.description)}</td><td style="padding:6px 8px;border-bottom:1px solid #eee;text-align:right">${l.quantity}${l.freeQty ? ` + ${l.freeQty} free` : ""}</td><td style="padding:6px 8px;border-bottom:1px solid #eee;text-align:right">${npr(l.total)}</td></tr>`).join("")
  const html = `<!doctype html><html><body style="font-family:Arial,sans-serif;color:#111;max-width:640px;margin:auto">
<h2 style="margin-bottom:4px">${paid ? "Thank you for your payment" : "Your invoice"}</h2>
<p style="margin-top:0;color:#555">${esc(buyer?.legalName)} · Invoice <b>${esc(inv.number)}</b> for order <b>${esc(inv.orderNumber)}</b> from ${esc(seller?.legalName)}</p>
<p style="font-size:18px;font-weight:bold;color:${paid ? "#047857" : "#b45309"}">${headline}</p>
<table style="width:100%;border-collapse:collapse;font-size:14px"><thead><tr style="background:#f5f5f5"><th style="padding:6px 8px;text-align:left">Item</th><th style="padding:6px 8px;text-align:right">Qty</th><th style="padding:6px 8px;text-align:right">Amount</th></tr></thead><tbody>${rows}</tbody></table>
<table style="width:100%;font-size:14px;margin-top:12px">
<tr><td>Subtotal</td><td style="text-align:right">${npr(inv.subtotal)}</td></tr><tr><td>Discount</td><td style="text-align:right">- ${npr(inv.discount)}</td></tr>
<tr><td>VAT</td><td style="text-align:right">${npr(inv.tax)}</td></tr><tr><td>Shipping</td><td style="text-align:right">${npr(inv.shipping)}</td></tr>
<tr><td><b>Total</b></td><td style="text-align:right"><b>${npr(inv.total)}</b></td></tr><tr><td>Paid</td><td style="text-align:right">${npr(inv.paid)}</td></tr></table>
<p style="color:#555;font-size:13px">The full tax invoice is attached as a PDF. You can also download it any time from your KM Pharma account under Finance → Invoices.</p>
</body></html>`
  const text = `${headline}\nInvoice ${inv.number} for order ${inv.orderNumber} from ${seller?.legalName ?? ""}.\nTotal ${npr(inv.total)}, paid ${npr(inv.paid)}.\nThe tax invoice is attached as a PDF.`
  const pdf = (await invoicePdfBuffer(inv)).toString("base64")
  for (const to of emails) await sendMail(to, subject, text, html, [{ filename: `${inv.number}.pdf`, contentBase64: pdf, contentType: "application/pdf" }])
  const sms = paid
    ? `KM Pharma: ${npr(inv.paid)} received for order ${inv.orderNumber}. Invoice ${inv.number} has been emailed to you.`
    : `KM Pharma: Invoice ${inv.number} for order ${inv.orderNumber}, ${npr(inv.total - inv.paid - inv.credited)} due ${inv.dueAt.toISOString().slice(0, 10)}. Sent to your email.`
  for (const to of phones) await enqueue("sms", "send", { to, text: sms })
  await Invoice.updateOne({ _id: inv._id }, { $set: { emailedAt: new Date() } })
  await notifyOrg(String(inv.buyerOrgId), { event: "invoice.issued", title: paid ? `Invoice ${inv.number} (paid)` : `Invoice ${inv.number}`, body: `${headline}. The bill was sent to ${emails.length} email address(es).`, link: `/account/finance/invoices/${inv._id}`, inAppOnly: true }, "finance:read").catch(() => undefined)
  logger.info({ invoice: inv.number, emails: emails.length, phones: phones.length, reason: d.reason }, "bill delivered")
  return { emails: emails.length, phones: phones.length }
}

registerInline("documents", "invoice-email", (d) => deliverBill(d as { invoiceId: string; reason: BillReason }))
