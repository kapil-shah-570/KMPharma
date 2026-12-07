import { Organization } from "../identity/models.js"
import { SellerOrder } from "../orders/order.models.js"
import { Invoice } from "./finance.models.js"

type Ref = { id: string; name: string }
type FinanceDoc = {
  toJSON: () => unknown
  buyerOrgId?: unknown
  sellerOrgId?: unknown
  sellerOrderId?: unknown
  sellerOrderIds?: unknown[]
  orderNumber?: string | null
  invoiceId?: unknown
}

/**
 * Finance list rows (invoices, payments, credit notes, refunds) as the portals render them:
 * `buyer`, `supplier`/`seller`, `order` and `invoice` references instead of bare ids.
 * Batched: at most 3 queries for a whole page, whatever its size.
 */
export async function enrichFinance(docs: FinanceDoc[]) {
  if (!docs.length) return []
  const soIds = [...new Set(docs.flatMap((d) => [d.sellerOrderId, ...(d.sellerOrderIds ?? [])]).filter(Boolean).map(String))]
  const sos = soIds.length ? await SellerOrder.find({ _id: { $in: soIds } }).select("number sellerOrgId buyerOrgId").lean() : []
  const soBy = new Map(sos.map((s) => [String(s._id), s]))
  const firstSo = (d: FinanceDoc) => soBy.get(String(d.sellerOrderId ?? d.sellerOrderIds?.[0] ?? ""))
  const orgIds = [...new Set(docs.flatMap((d) => [d.buyerOrgId, d.sellerOrgId ?? firstSo(d)?.sellerOrgId]).filter(Boolean).map(String))]
  const invIds = [...new Set(docs.map((d) => d.invoiceId).filter(Boolean).map(String))]
  const [orgs, invs] = await Promise.all([
    Organization.find({ _id: { $in: orgIds } }).select("legalName").lean(),
    invIds.length ? Invoice.find({ _id: { $in: invIds } }).select("number").lean() : Promise.resolve([]),
  ])
  const orgBy = new Map(orgs.map((o) => [String(o._id), o.legalName]))
  const invBy = new Map(invs.map((i) => [String(i._id), i.number]))
  const ref = (id: unknown): Ref | undefined => (id ? { id: String(id), name: orgBy.get(String(id)) ?? "" } : undefined)
  return docs.map((d) => {
    const so = firstSo(d)
    const sellerId = d.sellerOrgId ?? so?.sellerOrgId
    const supplier = ref(sellerId)
    return {
      ...(d.toJSON() as object),
      buyer: ref(d.buyerOrgId ?? so?.buyerOrgId),
      supplier, seller: supplier,
      order: so ? { id: String(so._id), number: so.number } : d.orderNumber ? { id: String(d.sellerOrderId ?? ""), number: d.orderNumber } : undefined,
      invoice: d.invoiceId ? { id: String(d.invoiceId), number: invBy.get(String(d.invoiceId)) ?? "" } : undefined,
    }
  })
}
