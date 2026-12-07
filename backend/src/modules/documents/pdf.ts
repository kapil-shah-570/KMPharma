import type { Response } from "express"
import PDFDocument from "pdfkit"
import { Organization } from "../identity/models.js"
import type { CreditNote, Invoice, Settlement } from "../finance/finance.models.js"
import type { PurchaseOrder, SellerOrder } from "../orders/order.models.js"

const npr = (minor?: number | null) => `NPR ${((minor ?? 0) / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const d = (x?: Date | null) => (x ? new Date(x).toISOString().slice(0, 10) : "")

interface Doc { title: string; number: string; date?: Date | null; from?: string[]; to?: string[]; meta?: [string, string][]; columns: { label: string; width: number; align?: "left" | "right" }[]; rows: string[][]; totals: [string, string][]; footer?: string }

async function orgLines(id: unknown) {
  const o = await Organization.findById(id).lean()
  if (!o) return []
  return [o.legalName, `${o.address?.line1 ?? ""}, ${o.address?.city ?? ""}`, `${o.address?.district ?? ""}, ${o.address?.province ?? ""}`, `PAN/VAT: ${o.panVatNumber}`, o.phone].filter(Boolean) as string[]
}

/** Streams a clean A4 business document. Content comes from server-side snapshots only. */
function render(res: Response, doc: Doc) {
  res.setHeader("Content-Type", "application/pdf")
  res.setHeader("Content-Disposition", `attachment; filename="${doc.number.replace(/[^\w.-]/g, "_")}.pdf"`)
  res.setHeader("Cache-Control", "private, no-store")
  const pdf = draw(doc)
  pdf.pipe(res)
  pdf.end()
}

/** Same document, rendered in memory (e.g. to attach to an email). */
function renderBuffer(doc: Doc): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const pdf = draw(doc)
    const chunks: Buffer[] = []
    pdf.on("data", (c: Buffer) => chunks.push(c))
    pdf.on("end", () => resolve(Buffer.concat(chunks)))
    pdf.on("error", reject)
    pdf.end()
  })
}

/** Lays out the document; the caller pipes and ends it. */
function draw(doc: Doc) {
  const pdf = new PDFDocument({ size: "A4", margin: 40, info: { Title: `${doc.title} ${doc.number}`, Producer: "KM Pharma" } })
  pdf.fontSize(18).font("Helvetica-Bold").text(doc.title, { continued: false })
  pdf.fontSize(10).font("Helvetica").fillColor("#555").text(`${doc.number}${doc.date ? `  ·  ${d(doc.date)}` : ""}`).fillColor("#000").moveDown()
  const top = pdf.y
  if (doc.from?.length) { pdf.font("Helvetica-Bold").text("From", 40, top); pdf.font("Helvetica").text(doc.from.join("\n"), 40, pdf.y, { width: 240 }) }
  if (doc.to?.length) { pdf.font("Helvetica-Bold").text("To", 310, top); pdf.font("Helvetica").text(doc.to.join("\n"), 310, pdf.y, { width: 240 }) }
  pdf.moveDown(2)
  pdf.x = 40
  for (const [k, v] of doc.meta ?? []) pdf.font("Helvetica-Bold").text(`${k}: `, { continued: true }).font("Helvetica").text(v)
  pdf.moveDown()
  const drawRow = (cells: string[], bold = false) => {
    const y = pdf.y
    let x = 40
    let h = 0
    pdf.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(9)
    doc.columns.forEach((c, i) => { pdf.text(cells[i] ?? "", x + 2, y, { width: c.width - 4, align: c.align ?? "left" }); h = Math.max(h, pdf.y - y); x += c.width })
    pdf.y = y + h + 4
    pdf.moveTo(40, pdf.y - 2).lineTo(555, pdf.y - 2).strokeColor("#e5e5e5").stroke()
    if (pdf.y > 760) { pdf.addPage(); pdf.y = 40 }
  }
  drawRow(doc.columns.map((c) => c.label), true)
  doc.rows.forEach((r) => drawRow(r))
  pdf.moveDown()
  for (const [k, v] of doc.totals) { pdf.font(k.startsWith("Total") || k.startsWith("Net") ? "Helvetica-Bold" : "Helvetica").fontSize(10).text(`${k}`, 330, pdf.y, { width: 120, continued: false }); pdf.moveUp().text(v, 450, pdf.y, { width: 105, align: "right" }) }
  if (doc.footer) pdf.moveDown(2).fontSize(8).fillColor("#666").text(doc.footer, 40, pdf.y, { width: 515 })
  return pdf
}

const itemCols = [{ label: "Item", width: 190 }, { label: "Batch", width: 80 }, { label: "Qty", width: 45, align: "right" as const }, { label: "Free", width: 35, align: "right" as const }, { label: "Rate", width: 60, align: "right" as const }, { label: "VAT", width: 45, align: "right" as const }, { label: "Amount", width: 60, align: "right" as const }]

export async function invoicePdf(res: Response, inv: InstanceType<typeof Invoice>) {
  render(res, await invoiceDoc(inv))
}

/** Invoice PDF as bytes (attached to the bill email). */
export async function invoicePdfBuffer(inv: InstanceType<typeof Invoice>) {
  return renderBuffer(await invoiceDoc(inv))
}

async function invoiceDoc(inv: InstanceType<typeof Invoice>): Promise<Doc> {
  return {
    title: "Tax invoice", number: inv.number, date: inv.issuedAt, from: await orgLines(inv.sellerOrgId), to: await orgLines(inv.buyerOrgId),
    meta: [["Order", inv.orderNumber ?? ""], ["Due date", d(inv.dueAt)], ["Status", inv.status]],
    columns: itemCols,
    rows: inv.lines.map((l) => [l.description ?? "", (l.batchNumbers ?? []).join(", "), String(l.quantity ?? 0), String(l.freeQty ?? 0), npr(l.unitPrice), `${l.taxRate ?? 0}%`, npr(l.total)]),
    totals: [["Subtotal", npr(inv.subtotal)], ["Discount", `- ${npr(inv.discount)}`], ["VAT", npr(inv.tax)], ["Shipping", npr(inv.shipping)], ["Total", npr(inv.total)], ["Paid", npr(inv.paid)], ["Credited", npr(inv.credited)], ["Balance due", npr(Math.max(0, inv.total - inv.paid - inv.credited))]],
    footer: "Computer-generated invoice from KM Pharma marketplace. Prices are the immutable order-time snapshot. Pharmaceutical goods are supplied only to verified licensed buyers.",
  }
}

export async function orderPdf(res: Response, so: InstanceType<typeof SellerOrder>) {
  render(res, {
    title: "Order confirmation", number: so.number, date: so.placedAt, from: await orgLines(so.sellerOrgId), to: [so.buyer?.name ?? "", so.branch?.name ?? "", `${so.shippingAddress?.line1 ?? ""}, ${so.shippingAddress?.city ?? ""}`],
    meta: [["Status", so.status], ["Payment", `${so.paymentMethod ?? ""} (${so.paymentStatus})`], ...(so.poNumber ? [["PO", so.poNumber] as [string, string]] : [])],
    columns: itemCols,
    rows: so.items.map((i) => [`${i.product?.name ?? ""} ${i.product?.strength ?? ""}`, i.allocations.map((a) => a.batchNumber).join(", "), String(i.quantity), String(i.freeQty), npr(i.unitPrice), `${i.taxRate ?? 0}%`, npr(i.total)]),
    totals: [["Subtotal", npr(so.subtotal)], ["Discount", `- ${npr(so.discount)}`], ["VAT", npr(so.tax)], ["Shipping", npr(so.shipping)], ["Total", npr(so.total)]],
  })
}

export async function poPdf(res: Response, po: InstanceType<typeof PurchaseOrder>) {
  render(res, {
    title: "Purchase order", number: po.number, date: po.createdAt, from: await orgLines(po.buyerOrgId),
    meta: [["Status", po.status], ["Requested by", po.requestedBy?.name ?? ""], ...(po.requiredBy ? [["Required by", d(po.requiredBy)] as [string, string]] : [])],
    columns: [{ label: "Item", width: 200 }, { label: "Supplier", width: 130 }, { label: "Qty", width: 50, align: "right" }, { label: "Rate", width: 65, align: "right" }, { label: "Amount", width: 70, align: "right" }],
    rows: po.items.map((i) => [i.productName ?? "", i.supplierName ?? "", String(i.quantity ?? 0), npr(i.unitPrice), npr(i.total)]),
    totals: [["Subtotal", npr(po.subtotal)], ["VAT", npr(po.tax)], ["Total", npr(po.total)]],
  })
}

export async function creditNotePdf(res: Response, cn: InstanceType<typeof CreditNote>) {
  render(res, { title: "Credit note", number: cn.number, date: cn.issuedAt, from: await orgLines(cn.sellerOrgId), to: await orgLines(cn.buyerOrgId), meta: [["Reason", cn.reason]], columns: [{ label: "Description", width: 400 }, { label: "Amount", width: 115, align: "right" }], rows: [[cn.reason, npr(cn.amount)]], totals: [["Total credit", npr(cn.amount)]] })
}

export async function settlementPdf(res: Response, st: InstanceType<typeof Settlement>) {
  render(res, {
    title: "Settlement statement", number: st.number, date: st.createdAt, to: await orgLines(st.sellerOrgId),
    meta: [["Period", `${d(st.periodStart)} to ${d(st.periodEnd)}`], ["Status", st.status], ...(st.bankTransfer?.reference ? [["Bank reference", st.bankTransfer.reference] as [string, string]] : [])],
    columns: [{ label: "Component", width: 400 }, { label: "Amount", width: 115, align: "right" }],
    rows: [["Gross sales", npr(st.gross)], ["Commission", `- ${npr(st.commission)}`], ["Fees", `- ${npr(st.fees)}`], ["Refunds", `- ${npr(st.refunds)}`], ["Adjustments", npr(st.adjustments)]],
    totals: [["Net payout", npr(st.netPayout)], ["TDS on commission (info)", npr(st.tax)]],
  })
}
