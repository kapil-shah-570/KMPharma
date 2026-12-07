import { AppError, notFound } from "../../lib/errors.js"
import type { Ctx } from "../../middleware/context.js"
import { Product } from "../catalog/catalog.models.js"
import { Organization } from "../identity/models.js"
import { quoteItems } from "../pricing/quote.service.js"
import { groupDTO, logoMap, productImageMap, totalsOf } from "./dto.js"
import { Cart } from "./order.models.js"

const MAX_LINES = 200
const MAX_QTY = 100_000

async function buyerOrg(ctx: Ctx) {
  const org = await Organization.findById(ctx.orgId)
  if (!org) throw notFound("Organization")
  return org
}

async function getOrCreate(orgId: string) {
  return (await Cart.findOne({ buyerOrgId: orgId })) ?? Cart.create({ buyerOrgId: orgId, items: [] })
}

/** Re-prices and re-validates the whole cart on every read; also records the price the buyer last saw per line. */
export async function cartDTO(ctx: Ctx) {
  const [cart, buyer] = await Promise.all([getOrCreate(ctx.orgId!), buyerOrg(ctx)])
  const { groups, issues } = await quoteItems(buyer, cart.items.map((i) => ({ productId: String(i.productId), variantId: i.variantId ? String(i.variantId) : undefined, quantity: i.quantity, itemId: String(i._id) })))

  const lastPrices = new Map(cart.items.map((i) => [String(i._id), i.lastUnitPrice]))
  const [image, logo] = await Promise.all([productImageMap(groups.flatMap((g) => g.lines.map((l) => l.product))), logoMap(groups.map((g) => g.seller))])
  const dtoGroups = groups.map((g) => groupDTO(g, 0, image, logo, lastPrices))

  // Persist the price now shown so the next read can flag changes since this view.
  let dirty = false
  for (const g of groups) for (const l of g.lines) {
    const item = l.itemId ? cart.items.id(l.itemId) : null
    if (item && item.lastUnitPrice !== l.unitPrice) { item.lastUnitPrice = l.unitPrice; dirty = true }
  }
  if (dirty) await cart.save()

  const allIssues = [
    ...issues,
    ...groups.flatMap((g) => [
      ...(g.meetsMinimum ? [] : [{ supplierId: String(g.seller._id), code: "MIN_ORDER_VALUE", message: `${g.seller.legalName} requires a minimum order of NPR ${(g.minOrderValue ?? 0) / 100}` }]),
      ...g.lines.flatMap((l) => l.issues.map((m) => ({ itemId: l.itemId, supplierId: String(g.seller._id), code: l.eligibility.purchasable ? "LINE_ISSUE" : "NOT_ELIGIBLE", message: `${l.product.name}: ${m}` }))),
    ]),
  ]
  return {
    id: String(cart._id), currency: "NPR", groups: dtoGroups,
    totals: totalsOf(groups.map((g) => ({ ...g, shipping: 0 }))),
    itemCount: cart.items.length,
    validation: { valid: allIssues.length === 0 && cart.items.length > 0, issues: allIssues },
    updatedAt: cart.updatedAt,
  }
}

async function assertAddable(productId: string, variantId?: string) {
  const p = await Product.findOne({ _id: productId, status: "active" }).select("variants").lean()
  if (!p) throw new AppError("NOT_FOUND", "Product is not available")
  if (variantId && !p.variants.some((v) => String(v._id) === variantId && v.status === "active")) throw new AppError("NOT_FOUND", "Selected pack is not available")
}

export async function addItem(ctx: Ctx, body: { productId: string; variantId?: string; quantity: number }) {
  await assertAddable(body.productId, body.variantId)
  const cart = await getOrCreate(ctx.orgId!)
  const existing = cart.items.find((i) => String(i.productId) === body.productId && String(i.variantId ?? "") === (body.variantId ?? ""))
  if (existing) existing.quantity = Math.min(MAX_QTY, existing.quantity + body.quantity)
  else {
    if (cart.items.length >= MAX_LINES) throw new AppError("BAD_REQUEST", `A cart can hold at most ${MAX_LINES} lines`)
    cart.items.push({ productId: body.productId, variantId: body.variantId, quantity: body.quantity, addedBy: ctx.userId })
  }
  await cart.save()
  return cartDTO(ctx)
}

export async function addBulk(ctx: Ctx, items: { productId: string; variantId?: string; quantity: number }[]) {
  const skipped: { productId: string; reason: string }[] = []
  const cart = await getOrCreate(ctx.orgId!)
  const products = await Product.find({ _id: { $in: items.map((i) => i.productId) }, status: "active" }).select("variants").lean()
  const byId = new Map(products.map((p) => [String(p._id), p]))
  for (const it of items) {
    const p = byId.get(it.productId)
    if (!p) { skipped.push({ productId: it.productId, reason: "Product is not available" }); continue }
    if (it.variantId && !p.variants.some((v) => String(v._id) === it.variantId && v.status === "active")) { skipped.push({ productId: it.productId, reason: "Pack not available" }); continue }
    const existing = cart.items.find((i) => String(i.productId) === it.productId && String(i.variantId ?? "") === (it.variantId ?? ""))
    if (existing) existing.quantity = Math.min(MAX_QTY, existing.quantity + it.quantity)
    else if (cart.items.length < MAX_LINES) cart.items.push({ productId: it.productId, variantId: it.variantId, quantity: it.quantity, addedBy: ctx.userId })
    else skipped.push({ productId: it.productId, reason: "Cart is full" })
  }
  await cart.save()
  return { ...(await cartDTO(ctx)), skipped }
}

export async function updateItem(ctx: Ctx, itemId: string, quantity: number) {
  const cart = await getOrCreate(ctx.orgId!)
  const item = cart.items.id(itemId)
  if (!item) throw notFound("Cart item")
  item.quantity = quantity
  await cart.save()
  return cartDTO(ctx)
}

export async function removeItem(ctx: Ctx, itemId: string) {
  await Cart.updateOne({ buyerOrgId: ctx.orgId }, { $pull: { items: { _id: itemId } } })
  return cartDTO(ctx)
}

export async function clearCart(ctx: Ctx) {
  await Cart.updateOne({ buyerOrgId: ctx.orgId }, { $set: { items: [] } })
  return cartDTO(ctx)
}

/** Price quote for arbitrary lines (quick order, compare, PO drafting). Never persisted. */
export async function quote(ctx: Ctx, items: { productId: string; variantId?: string; quantity: number }[]) {
  const buyer = await buyerOrg(ctx)
  const { groups, issues } = await quoteItems(buyer, items.map((i, idx) => ({ ...i, itemId: String(idx) })))
  const [image, logo] = await Promise.all([productImageMap(groups.flatMap((g) => g.lines.map((l) => l.product))), logoMap(groups.map((g) => g.seller))])
  return { groups: groups.map((g) => groupDTO(g, 0, image, logo)), totals: totalsOf(groups.map((g) => ({ ...g, shipping: 0 }))), issues }
}

export { MAX_QTY }
