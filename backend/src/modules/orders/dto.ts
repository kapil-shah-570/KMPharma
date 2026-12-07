import type { Types } from "mongoose"
import { toMajor } from "../../lib/money.js"
import { fileRefs } from "../files/files.service.js"
import type { QuotedGroup, QuotedLine } from "../pricing/quote.service.js"

type OrgLike = { _id: Types.ObjectId | string; slug?: string | null; legalName: string; logoFileId?: Types.ObjectId | null; type: string; status: string; address?: { city?: string | null; province?: string | null } | null }

/** Resolve logos for many orgs in one query. */
export async function logoMap(orgs: OrgLike[]) {
  const refs = await fileRefs(orgs.map((o) => o.logoFileId))
  return (o: OrgLike) => (o.logoFileId ? refs.get(String(o.logoFileId))?.url : undefined)
}

export function supplierSummary(o: OrgLike, logo?: (o: OrgLike) => string | undefined) {
  return {
    id: String(o._id), slug: o.slug ?? String(o._id), name: o.legalName, logoUrl: logo?.(o), type: o.type,
    verified: o.status === "verified", location: { city: o.address?.city ?? "", province: o.address?.province ?? "" },
  }
}

/** First product image per product id. */
export async function productImageMap(products: { _id: Types.ObjectId | string; imageIds?: (Types.ObjectId | string)[] | null }[]) {
  const refs = await fileRefs(products.map((p) => p.imageIds?.[0]))
  return (p: { imageIds?: (Types.ObjectId | string)[] | null }) => (p.imageIds?.[0] ? refs.get(String(p.imageIds[0]))?.url : undefined)
}

export const totalsOf = (gs: { subtotal: number; discount: number; tax: number; shipping: number; total: number }[]) => ({
  subtotal: toMajor(gs.reduce((s, g) => s + g.subtotal, 0)),
  discount: toMajor(gs.reduce((s, g) => s + g.discount, 0)),
  tax: toMajor(gs.reduce((s, g) => s + g.tax, 0)),
  shipping: toMajor(gs.reduce((s, g) => s + g.shipping, 0)),
  total: toMajor(gs.reduce((s, g) => s + g.total, 0)),
})

export function lineDTO(l: QuotedLine, image: (p: QuotedLine["product"]) => string | undefined, lastUnitPrice?: number | null) {
  const variant = l.variantId ? l.product.variants.find((v) => String(v._id) === l.variantId) : undefined
  return {
    id: l.itemId ?? `${l.productId}:${l.variantId ?? ""}`,
    product: { id: l.productId, slug: l.product.slug, name: l.product.name, strength: l.product.strength, dosageForm: l.product.dosageForm, packageSize: variant?.packageSize ?? l.product.packageSize, prescriptionClass: l.product.prescriptionClass, imageUrl: image(l.product) },
    variantId: l.variantId, variantName: variant?.name,
    quantity: l.quantity, minOrderQty: l.minOrderQty, maxOrderQty: l.maxOrderQty,
    unitPrice: toMajor(l.unitPrice), lineSubtotal: toMajor(l.lineSubtotal), discount: toMajor(l.discount), freeQty: l.freeQty,
    tax: toMajor(l.tax), total: toMajor(l.total), appliedOffers: l.discounts.map((d) => d.label),
    available: l.issues.length === 0, availableQty: l.availableQty,
    priceChanged: lastUnitPrice != null && lastUnitPrice !== l.unitPrice ? { from: toMajor(lastUnitPrice), to: toMajor(l.unitPrice) } : undefined,
    issues: l.issues,
  }
}

export function groupDTO(g: QuotedGroup, shipping: number, image: (p: QuotedLine["product"]) => string | undefined, logo: (o: OrgLike) => string | undefined, lastPrices?: Map<string, number | null | undefined>) {
  return {
    supplier: supplierSummary(g.seller, logo),
    items: g.lines.map((l) => lineDTO(l, image, l.itemId ? lastPrices?.get(l.itemId) : undefined)),
    subtotal: toMajor(g.subtotal), discount: toMajor(g.discount), tax: toMajor(g.tax), shipping: toMajor(shipping), total: toMajor(g.total + shipping),
    minOrderValue: toMajor(g.minOrderValue), meetsMinimum: g.meetsMinimum, deliveryEstimateDays: { min: 2, max: 5 },
  }
}
