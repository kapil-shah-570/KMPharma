import type { ClientSession, Types } from "mongoose"
import { env } from "../../config/env.js"
import { randomToken } from "../../lib/crypto.js"
import { AppError, notFound } from "../../lib/errors.js"
import { logger } from "../../lib/logger.js"
import { toMajor } from "../../lib/money.js"
import { oid, withTransaction } from "../../lib/mongo.js"
import { actorOf, type Ctx } from "../../middleware/context.js"
import { appendAudit } from "../audit/audit.model.js"
import { nextNumber } from "../common/counter.model.js"
import { CreditAccount, Payment } from "../finance/finance.models.js"
import { commissionFor, loadCommissionRules } from "../finance/commission.service.js"
import { Branch, DeliveryAddress, Member, Organization } from "../identity/models.js"
import { Batch, StockReservation } from "../inventory/inventory.models.js"
import { releaseReservations, reserveFefo } from "../inventory/stock.service.js"
import { notifyOrg, notifyUsers } from "../notifications/notify.js"
import { assertPlaceable, quoteItems, type QuotedGroup } from "../pricing/quote.service.js"
import { Promotion } from "../pricing/pricing.models.js"
import { getSettings } from "../settings/settings.model.js"
import { groupDTO, logoMap, productImageMap, totalsOf } from "./dto.js"
import { ApprovalRule, Cart, CheckoutSession, Order, OrderEvent, PurchaseOrder, SellerOrder } from "./order.models.js"

/* ------------------------------- Shipping (server-defined; client only picks an id) ------------------------------- */
const SHIPPING = [
  { id: "standard", label: "Standard delivery", cost: 15_000, freeOver: 500_000, days: { min: 3, max: 5 } },
  { id: "express", label: "Express delivery", cost: 40_000, freeOver: null, days: { min: 1, max: 2 } },
  { id: "pickup", label: "Pick up from supplier warehouse", cost: 0, freeOver: null, days: { min: 0, max: 1 } },
] as const
const shippingCost = (id: string, subtotalAfterDiscount: number) => {
  const o = SHIPPING.find((s) => s.id === id) ?? SHIPPING[0]
  return o.freeOver != null && subtotalAfterDiscount >= o.freeOver ? 0 : o.cost
}
const shippingOptionsFor = (g: QuotedGroup) => SHIPPING.map((s) => ({ id: s.id, label: s.label, cost: toMajor(shippingCost(s.id, g.subtotal - g.discount))!, days: s.days }))

type CheckoutDoc = InstanceType<typeof CheckoutSession>
/** Reservations are matched to lines by product AND pack/variant. */
const lineKey = (productId: unknown, variantId?: unknown) => `${String(productId)}:${variantId ? String(variantId) : ""}`
const gatewayOf = (method: string) => (method === "cash_on_delivery" ? "cash" : method)
const paymentStartUrl = (provider: string, startToken: string) => `${env.PAYMENT_RETURN_BASE_URL.replace(/\/return$/, "")}/${provider}/start/${startToken}`

/**
 * Offline payments (bank transfer, cheque, cash) are verified by the receiving seller, so each seller order gets its own
 * payment record: one seller can never confirm (or reject) money owed to another.
 */
async function createOfflinePayments(sos: InstanceType<typeof SellerOrder>[], base: { buyerOrgId: unknown; orderId: unknown; checkoutId?: unknown; createdBy?: { id: string; name: string } }, session: ClientSession) {
  for (const so of sos) {
    await Payment.create([{
      reference: await nextNumber("PAY", session), gateway: gatewayOf(so.paymentMethod ?? "manual"), type: "order_payment", buyerOrgId: base.buyerOrgId, sellerOrgId: so.sellerOrgId,
      orderId: base.orderId, sellerOrderIds: [so._id], checkoutId: base.checkoutId, amount: so.total, status: "pending", createdBy: base.createdBy,
    }], { session })
  }
}
type BuyerDoc = InstanceType<typeof Organization>

async function loadBuyer(ctx: Ctx) {
  const buyer = await Organization.findById(ctx.orgId)
  if (!buyer) throw notFound("Organization")
  if (buyer.status !== "verified") throw new AppError("NOT_ELIGIBLE", "Purchasing requires a verified organization with valid licenses")
  return buyer
}

async function loadOwn(ctx: Ctx, id: string, session?: ClientSession) {
  const c = await CheckoutSession.findOne({ _id: id, buyerOrgId: ctx.orgId }).session(session ?? null)
  if (!c) throw notFound("Checkout")
  return c
}

const minShelfLifeDays = async () => ((await getSettings()).policies?.minShelfLifeMonths ?? 6) * 30

/** Approval routing: first active rule whose amount band (and branch scope) matches. */
async function approvalFor(buyer: BuyerDoc, branchId: string | undefined, total: number, hasRegulated: boolean) {
  if (!buyer.purchaseApproval?.enabled) return null
  const rules = await ApprovalRule.find({ orgId: buyer._id, active: true }).sort({ minAmount: -1 })
  for (const r of rules) {
    if (r.branchIds.length && (!branchId || !r.branchIds.some((b) => String(b) === branchId))) continue
    if (r.regulatedOnly && !hasRegulated) continue
    if (total < r.minAmount || (r.maxAmount != null && total > r.maxAmount)) continue
    return r
  }
  return null
}

/* ------------------------------- DTO ------------------------------- */
async function sessionDTO(ctx: Ctx, c: CheckoutDoc) {
  const buyer = await Organization.findById(ctx.orgId)
  const { groups, issues } = await quoteItems(buyer, c.items.map((i, idx) => ({ productId: String(i.productId), variantId: i.variantId ? String(i.variantId) : undefined, quantity: i.quantity!, itemId: String(idx) })))
  const shippingSel = (c.shipping ?? {}) as Record<string, string>
  const notes = (c.notes ?? {}) as Record<string, string>
  const [image, logo] = await Promise.all([productImageMap(groups.flatMap((g) => g.lines.map((l) => l.product))), logoMap(groups.map((g) => g.seller))])

  const held = await StockReservation.aggregate([{ $match: { checkoutId: c._id, status: "held" } }, { $group: { _id: { p: "$productId", v: "$variantId" }, qty: { $sum: "$quantity" } } }])
  const heldBy = new Map(held.map((h: { _id: { p: Types.ObjectId; v?: Types.ObjectId | null }; qty: number }) => [lineKey(h._id.p, h._id.v), h.qty]))

  const outIssues: { code: string; message: string; itemId?: string }[] = issues.map((i) => ({ code: i.code, message: i.message, itemId: i.itemId }))
  const gDTO = groups.map((g) => {
    const sid = String(g.seller._id)
    const sel = shippingSel[sid] ?? "standard"
    const ship = shippingCost(sel, g.subtotal - g.discount)
    for (const l of g.lines) {
      l.issues.forEach((m) => outIssues.push({ code: l.eligibility.purchasable ? "LINE_ISSUE" : "NOT_ELIGIBLE", message: `${l.product.name}: ${m}`, itemId: l.itemId }))
      if (c.status === "open" && (heldBy.get(lineKey(l.productId, l.variantId)) ?? 0) < l.quantity + l.freeQty) outIssues.push({ code: "RESERVATION_MISSING", message: `${l.product.name}: stock is no longer reserved`, itemId: l.itemId })
    }
    if (!g.meetsMinimum) outIssues.push({ code: "MIN_ORDER_VALUE", message: `${g.seller.legalName} requires a minimum order of NPR ${(g.minOrderValue ?? 0) / 100}` })
    return { ...groupDTO(g, ship, image, logo), shippingOptions: shippingOptionsFor(g), selectedShippingId: sel, notes: notes[sid], _ship: ship }
  })
  const credits = await CreditAccount.find({ buyerOrgId: ctx.orgId, sellerOrgId: { $in: groups.map((g) => g.seller._id) }, status: "approved" })
  const sellerName = new Map(groups.map((g) => [String(g.seller._id), g.seller.legalName]))
  const total = groups.reduce((s, g, i) => s + g.total + gDTO[i]._ship, 0)
  const hasRegulated = groups.some((g) => g.lines.some((l) => ["controlled", "narcotic"].includes(l.product.prescriptionClass)))
  const rule = buyer ? await approvalFor(buyer, c.branchId ? String(c.branchId) : undefined, total, hasRegulated) : null
  const hasControlled = hasRegulated

  return {
    id: String(c._id), currency: "NPR", reservedUntil: c.reservedUntil, status: c.status,
    branchId: c.branchId ? String(c.branchId) : "", addressId: c.addressId ? String(c.addressId) : "",
    groups: gDTO.map(({ _ship, ...g }) => g),
    totals: totalsOf(groups.map((g, i) => ({ ...g, shipping: gDTO[i]._ship, total: g.total + gDTO[i]._ship }))),
    paymentOptions: [
      { method: "gateway", label: "Pay online", description: "eSewa or Khalti. Your order is confirmed after the payment is verified.", available: true, providers: [{ id: "esewa", name: "eSewa" }, { id: "khalti", name: "Khalti" }] },
      { method: "bank_transfer", label: "Bank transfer", description: "Upload proof after transfer; the supplier verifies receipt.", available: true },
      { method: "credit", label: "Supplier trade credit", available: credits.length > 0, unavailableReason: credits.length ? undefined : "No approved credit account with these suppliers" },
      { method: "cash_on_delivery", label: "Cash on delivery", available: !hasControlled, unavailableReason: hasControlled ? "Not available for controlled substances" : undefined },
      { method: "cheque", label: "Cheque", available: true },
    ],
    credit: credits.map((a) => ({ supplierId: String(a.sellerOrgId), supplierName: sellerName.get(String(a.sellerOrgId)) ?? "", limit: toMajor(a.limit), used: toMajor(a.used), available: toMajor(Math.max(0, a.limit - a.used)), days: a.creditDays })),
    requiresApproval: !!rule, approvalReason: rule ? `Orders matching "${rule.name}" need approval before they are sent to suppliers` : undefined,
    issues: outIssues,
  }
}

/* ------------------------------- Create / update / cancel ------------------------------- */
export async function createCheckout(ctx: Ctx, body: { branchId?: string; itemIds?: string[]; items?: { productId: string; variantId?: string; quantity: number }[] }, opts: { raw?: boolean } = {}) {
  const buyer = await loadBuyer(ctx)
  const cart = body.items ? null : await Cart.findOne({ buyerOrgId: ctx.orgId })
  const items = body.items ?? (cart?.items ?? []).filter((i) => !body.itemIds?.length || body.itemIds.includes(String(i._id))).map((i) => ({ productId: String(i.productId), variantId: i.variantId ? String(i.variantId) : undefined, quantity: i.quantity }))
  if (!items.length) throw new AppError("BAD_REQUEST", "Your cart is empty")

  const branch = body.branchId
    ? await Branch.findOne({ _id: body.branchId, orgId: ctx.orgId, status: "active" })
    : await Branch.findOne({ orgId: ctx.orgId, status: "active" }).sort({ isDefault: -1, createdAt: 1 })
  if (!branch) throw new AppError("BAD_REQUEST", "Add an active branch before checking out")
  if (ctx.branchIds.length && !ctx.branchIds.includes(String(branch._id))) throw new AppError("FORBIDDEN", "You cannot order for this branch")
  const address = await DeliveryAddress.findOne({ orgId: ctx.orgId, branchId: branch._id }).sort({ isDefault: -1 })

  const { groups } = await quoteItems(buyer, items)
  const shelf = await minShelfLifeDays()
  const reservedUntil = new Date(Date.now() + env.CHECKOUT_RESERVATION_MINUTES * 60_000)

  // One open checkout per buyer: release earlier holds so stock is not hoarded.
  const previous = await CheckoutSession.find({ buyerOrgId: ctx.orgId, status: "open" })
  for (const p of previous) await withTransaction(async (s) => { await releaseReservations({ checkoutId: p._id }, s); await CheckoutSession.updateOne({ _id: p._id }, { status: "cancelled" }, { session: s }) })

  const checkout = await withTransaction(async (session) => {
    const [c] = await CheckoutSession.create([{
      buyerOrgId: ctx.orgId, userId: ctx.userId, branchId: branch._id, addressId: address?._id, reservedUntil,
      items: groups.flatMap((g) => g.lines.map((l) => ({ productId: l.productId, variantId: l.variantId, quantity: l.quantity, sellerOrgId: g.seller._id }))),
    }], { session })
    // Reserve only placeable lines; others surface as issues on the session.
    for (const g of groups) for (const l of g.lines) {
      if (!l.eligibility.purchasable || l.availableQty < l.quantity + l.freeQty) continue
      try {
        await reserveFefo({ sellerOrgId: String(g.seller._id), buyerOrgId: ctx.orgId!, productId: l.productId, variantId: l.variantId, quantity: l.quantity + l.freeQty, minShelfLifeDays: shelf, checkoutId: String(c._id), expiresAt: reservedUntil, session })
      } catch (e) {
        if (!(e instanceof AppError && e.code === "INSUFFICIENT_STOCK")) throw e
      }
    }
    return c
  })
  if (opts.raw) return checkout
  return sessionDTO(ctx, checkout)
}

export async function getCheckout(ctx: Ctx, id: string) {
  const c = await loadOwn(ctx, id)
  if (c.status === "open" && c.reservedUntil < new Date()) await expireCheckout(c._id)
  return sessionDTO(ctx, await loadOwn(ctx, id))
}

export async function updateCheckout(ctx: Ctx, id: string, body: { branchId?: string; addressId?: string; shipping?: { supplierId: string; optionId: string }[]; notes?: { supplierId: string; notes: string }[] }) {
  const c = await loadOwn(ctx, id)
  if (c.status !== "open") throw new AppError("INVALID_STATE", "This checkout is no longer open")
  if (body.branchId) {
    const b = await Branch.findOne({ _id: body.branchId, orgId: ctx.orgId, status: "active" })
    if (!b) throw notFound("Branch")
    if (ctx.branchIds.length && !ctx.branchIds.includes(body.branchId)) throw new AppError("FORBIDDEN", "You cannot order for this branch")
    c.branchId = b._id
    if (!body.addressId) c.addressId = (await DeliveryAddress.findOne({ orgId: ctx.orgId, branchId: b._id }).sort({ isDefault: -1 }))?._id
  }
  if (body.addressId) {
    const a = await DeliveryAddress.findOne({ _id: body.addressId, orgId: ctx.orgId, ...(c.branchId ? { branchId: c.branchId } : {}) })
    if (!a) throw new AppError("BAD_REQUEST", "Address does not belong to the selected branch")
    c.addressId = a._id
  }
  if (body.shipping) {
    const sel = { ...(c.shipping as Record<string, string>) }
    for (const s of body.shipping) {
      if (!SHIPPING.some((o) => o.id === s.optionId)) throw new AppError("VALIDATION_ERROR", "Unknown shipping option")
      sel[s.supplierId] = s.optionId
    }
    c.shipping = sel
    c.markModified("shipping")
  }
  if (body.notes) {
    const n = { ...(c.notes as Record<string, string>) }
    for (const x of body.notes) n[x.supplierId] = x.notes
    c.notes = n
    c.markModified("notes")
  }
  await c.save()
  return sessionDTO(ctx, c)
}

export async function cancelCheckout(ctx: Ctx, id: string) {
  const c = await loadOwn(ctx, id)
  if (c.status !== "open") return { id, status: c.status }
  await withTransaction(async (s) => {
    await releaseReservations({ checkoutId: c._id }, s)
    await CheckoutSession.updateOne({ _id: c._id, status: "open" }, { status: "cancelled" }, { session: s })
  })
  return { id, status: "cancelled" }
}

/** Used by the sweeper job and lazily on read. */
export async function expireCheckout(id: Types.ObjectId | string) {
  await withTransaction(async (s) => {
    const upd = await CheckoutSession.updateOne({ _id: id, status: "open" }, { status: "expired" }, { session: s })
    if (upd.modifiedCount) await releaseReservations({ checkoutId: id }, s)
  })
}

/* ------------------------------- Place ------------------------------- */
export interface PlaceBody { paymentMethod: "gateway" | "bank_transfer" | "credit" | "cash_on_delivery" | "cheque"; provider?: "esewa" | "khalti"; useCreditFor: string[]; poReference?: string; acceptTerms: true }

export async function placeOrder(ctx: Ctx, id: string, body: PlaceBody, opts: { approvedPoId?: string } = {}) {
  if (body.paymentMethod === "gateway" && !body.provider) throw new AppError("VALIDATION_ERROR", "Choose a payment provider", [{ field: "provider", message: "Required" }])
  const buyer = await loadBuyer(ctx)
  const settings = await getSettings()

  const result = await withTransaction(async (session) => {
    // Lock the checkout by flipping status atomically; concurrent place calls fail here.
    const c = await CheckoutSession.findOneAndUpdate({ _id: id, buyerOrgId: ctx.orgId, status: "open" }, { $set: { status: "placed" } }, { session, new: true })
    if (!c) {
      const existing = await CheckoutSession.findOne({ _id: id, buyerOrgId: ctx.orgId }).session(session)
      if (existing?.status === "placed" && existing.result) return existing.result as Record<string, unknown>
      throw new AppError("INVALID_STATE", "This checkout is no longer open")
    }
    if (c.reservedUntil < new Date()) throw new AppError("INVALID_STATE", "Your stock reservation expired. Review your cart and check out again.")
    const branch = await Branch.findOne({ _id: c.branchId, orgId: ctx.orgId }).session(session)
    const address = await DeliveryAddress.findOne({ _id: c.addressId, orgId: ctx.orgId }).session(session)
    if (!branch || !address) throw new AppError("BAD_REQUEST", "Select a delivery branch and address")

    // Authoritative re-price at place time.
    const { groups, issues } = await quoteItems(buyer, c.items.map((i) => ({ productId: String(i.productId), variantId: i.variantId ? String(i.variantId) : undefined, quantity: i.quantity! })))
    if (issues.length) throw new AppError("NOT_ELIGIBLE", issues[0].message)
    for (const g of groups) for (const l of g.lines) l.issues = l.issues.filter((m) => !/in stock|Out of stock/.test(m)) // stock is held by reservation below
    assertPlaceable(groups)

    // Reservations must still cover every line.
    const reservations = await StockReservation.find({ checkoutId: c._id, status: "held" }).session(session)
    const resByLine = new Map<string, typeof reservations>()
    for (const r of reservations) { const k = lineKey(r.productId, r.variantId); const a = resByLine.get(k); if (a) a.push(r); else resByLine.set(k, [r]) }
    for (const g of groups) for (const l of g.lines) {
      const have = (resByLine.get(lineKey(l.productId, l.variantId)) ?? []).reduce((s, r) => s + r.quantity, 0)
      if (have < l.quantity + l.freeQty) throw new AppError("INSUFFICIENT_STOCK", `${l.product.name}: stock is no longer reserved. Check out again.`)
    }

    // Promotion usage limits: one use per seller order that applied the offer, counted atomically so concurrent
    // checkouts can never exceed the limit.
    for (const g of groups) {
      for (const promotionId of new Set(g.lines.map((l) => l.appliedPromotionId).filter(Boolean))) {
        const upd = await Promotion.updateOne({ _id: promotionId, $or: [{ usageLimit: null }, { $expr: { $lt: ["$usedCount", "$usageLimit"] } }] }, { $inc: { usedCount: 1 } }, { session })
        if (!upd.modifiedCount) throw new AppError("PRICE_CHANGED", "An offer in your order has reached its usage limit. Review your cart and check out again.")
      }
    }

    const shipSel = (c.shipping ?? {}) as Record<string, string>
    const shipOf = (g: QuotedGroup) => shippingCost(shipSel[String(g.seller._id)] ?? "standard", g.subtotal - g.discount)
    const grand = groups.reduce((s, g) => s + g.total + shipOf(g), 0)
    if (buyer.purchaseLimits?.perOrderValue && grand > buyer.purchaseLimits.perOrderValue) throw new AppError("NOT_ELIGIBLE", "This order exceeds your organization's per-order purchase limit")
    if (buyer.purchaseLimits?.monthlyValue) {
      const since = new Date(new Date().getFullYear(), new Date().getMonth(), 1)
      const [agg] = await Order.aggregate([{ $match: { buyerOrgId: buyer._id, placedAt: { $gte: since }, status: { $nin: ["cancelled", "rejected"] } } }, { $group: { _id: null, t: { $sum: "$total" } } }]).session(session)
      if ((agg?.t ?? 0) + grand > buyer.purchaseLimits.monthlyValue) throw new AppError("NOT_ELIGIBLE", "This order exceeds your organization's monthly purchase limit")
    }

    const hasRegulated = groups.some((g) => g.lines.some((l) => ["controlled", "narcotic"].includes(l.product.prescriptionClass)))
    if (body.paymentMethod === "cash_on_delivery" && hasRegulated) throw new AppError("NOT_ELIGIBLE", "Cash on delivery is not available for controlled substances")
    const rule = opts.approvedPoId ? null : await approvalFor(buyer, String(branch._id), grand, hasRegulated)

    // Trade credit: atomic conditional increment per supplier.
    const creditSellers = new Set(body.paymentMethod === "credit" ? groups.map((g) => String(g.seller._id)) : body.useCreditFor)
    const creditDays = new Map<string, number>()
    for (const g of groups) {
      const sid = String(g.seller._id)
      if (!creditSellers.has(sid)) continue
      const amount = g.total + shipOf(g)
      const acc = await CreditAccount.findOneAndUpdate(
        { sellerOrgId: g.seller._id, buyerOrgId: buyer._id, status: "approved", $expr: { $gte: [{ $subtract: ["$limit", "$used"] }, amount] } },
        { $inc: { used: amount } }, { session, new: true },
      )
      if (!acc) throw new AppError("NOT_ELIGIBLE", `Insufficient credit with ${g.seller.legalName}`)
      creditDays.set(sid, acc.creditDays)
    }

    const orderNumber = await nextNumber("ORD", session)
    const requestedBy = { id: ctx.userId, name: ctx.name }
    const existingPo = opts.approvedPoId ? await PurchaseOrder.findOne({ _id: opts.approvedPoId, buyerOrgId: buyer._id, status: "approved" }).session(session) : null
    if (opts.approvedPoId && !existingPo) throw new AppError("INVALID_STATE", "Purchase order is not approved")
    const poNumber = existingPo?.number ?? (await nextNumber("PO", session))
    const [po] = existingPo ? [existingPo] : await PurchaseOrder.create([{
      number: poNumber, buyerOrgId: buyer._id, branchId: branch._id, source: "checkout", checkoutId: c._id, requestedBy,
      status: rule ? "pending_approval" : "sent", notes: body.poReference,
      items: groups.flatMap((g) => g.lines.map((l) => ({ productId: l.productId, variantId: l.variantId, productName: l.product.name, supplierId: g.seller._id, supplierName: g.seller.legalName, quantity: l.quantity, unitPrice: l.unitPrice, taxRate: l.taxRate, tax: l.tax, total: l.total }))),
      subtotal: groups.reduce((s, g) => s + g.subtotal - g.discount, 0), tax: groups.reduce((s, g) => s + g.tax, 0), total: grand,
      approvals: rule ? rule.levels.map((lv) => ({ level: lv.level, approverIds: lv.approverUserIds.map(String) })) : [],
    }], { session })

    const [order] = await Order.create([{
      number: orderNumber, buyerOrgId: buyer._id, purchaseOrderId: po._id, checkoutId: c._id, branchId: branch._id,
      subtotal: groups.reduce((s, g) => s + g.subtotal, 0), discount: groups.reduce((s, g) => s + g.discount, 0), tax: groups.reduce((s, g) => s + g.tax, 0),
      shipping: groups.reduce((s, g) => s + shipOf(g), 0), total: grand, paymentMethod: body.paymentMethod, paymentProvider: body.paymentMethod === "gateway" ? body.provider : undefined,
      paymentStatus: body.paymentMethod === "credit" ? "credit" : "unpaid", status: rule ? "pending_approval" : "pending", awaitingApproval: !!rule,
    }], { session })

    const notes = (c.notes ?? {}) as Record<string, string>
    const commissionRules = await loadCommissionRules()
    const sellerOrders: InstanceType<typeof SellerOrder>[] = []
    let idx = 0
    for (const g of groups) {
      idx++
      const sid = String(g.seller._id)
      const ship = shipOf(g)
      const usesCredit = creditSellers.has(sid)
      let commissionEstimate = 0
      for (const l of g.lines) commissionEstimate += (await commissionFor({ sellerId: sid, categoryId: String(l.product.categoryId), base: l.total - l.tax }, commissionRules)).commission
      const [so] = await SellerOrder.create([{
        number: `${orderNumber}-${idx}`, orderId: order._id, sellerOrgId: g.seller._id, buyerOrgId: buyer._id,
        buyer: { name: buyer.legalName, type: buyer.type, email: buyer.email, phone: buyer.phone },
        seller: { name: g.seller.legalName, slug: g.seller.slug },
        branch: { id: branch._id, name: branch.name },
        shippingAddress: { line1: address.line1, line2: address.line2, country: address.country, province: address.province, district: address.district, city: address.city, postalCode: address.postalCode },
        items: g.lines.map((l) => ({
          productId: l.productId, variantId: l.variantId,
          product: { name: l.product.name, slug: l.product.slug, sku: l.product.sku, strength: l.product.strength, prescriptionClass: l.product.prescriptionClass, categoryId: l.product.categoryId },
          quantity: l.quantity, freeQty: l.freeQty, unitBasePrice: l.unitBasePrice, unitPrice: l.unitPrice, discount: l.discount, tax: l.tax, total: l.total, lineSubtotal: l.lineSubtotal,
          discounts: l.discounts, taxRate: l.taxRate, priceSource: l.priceSource, ruleId: l.appliedRuleId, promotionId: l.appliedPromotionId,
          allocations: [],
        })),
        subtotal: g.subtotal, discount: g.discount, tax: g.tax, shipping: ship, total: g.total + ship, commissionEstimate,
        status: rule ? "pending_approval" : "pending", paymentMethod: usesCredit ? "credit" : body.paymentMethod, paymentStatus: usesCredit ? "credit" : "unpaid", creditUsed: usesCredit,
        purchaseOrderId: po._id, poNumber, poReference: body.poReference, notes: notes[sid], shippingOptionId: shipSel[sid] ?? "standard",
      }], { session })

      // Commit reservations to this sub-order (FEFO allocations become the order's batch allocations).
      for (const item of so.items) {
        const pool = resByLine.get(lineKey(item.productId, item.variantId)) ?? []
        let need = item.quantity + item.freeQty
        while (need > 0 && pool.length) {
          const r = pool.shift()!
          const b = await Batch.findById(r.batchId).select("batchNumber expiresAt warehouseId").session(session)
          item.allocations.push({ batchId: r.batchId, batchNumber: b?.batchNumber, expiresAt: b?.expiresAt, warehouseId: b?.warehouseId, quantity: r.quantity, reservationId: r._id })
          need -= r.quantity
        }
      }
      await so.save({ session })
      const holdUntil = rule ? new Date(Date.now() + env.APPROVAL_RESERVATION_HOURS * 3600_000) : new Date(Date.now() + 30 * 864e5)
      await StockReservation.updateMany({ _id: { $in: so.items.flatMap((i) => i.allocations.map((a) => a.reservationId)) } }, { $set: { status: "committed", sellerOrderId: so._id, expiresAt: holdUntil } }, { session })
      await OrderEvent.create([{ sellerOrderId: so._id, orderId: order._id, status: so.status, note: rule ? "Awaiting buyer approval" : "Order placed", actor: { id: ctx.userId, name: ctx.name, side: "buyer" } }], { session })
      sellerOrders.push(so)
    }
    po.orderId = order._id
    if (existingPo) { po.status = "sent"; po.checkoutId = c._id }
    await po.save({ session })

    // Payment record. Never marked paid here: gateway success requires server-side verification.
    let payment: { redirectUrl: string } | undefined
    const payable = sellerOrders.filter((so) => !so.creditUsed)
    if (payable.length && body.paymentMethod !== "credit" && !rule) {
      if (body.paymentMethod === "gateway") {
        // One gateway payment for all suppliers: the gateway (not a seller) verifies it.
        const startToken = randomToken(24)
        await Payment.create([{ startToken,
          reference: await nextNumber("PAY", session), gateway: body.provider, type: "order_payment", buyerOrgId: buyer._id, orderId: order._id,
          sellerOrderIds: payable.map((s) => s._id), checkoutId: c._id, amount: payable.reduce((s, so) => s + so.total, 0),
          status: "pending", createdBy: { id: ctx.userId, name: ctx.name },
        }], { session })
        payment = { redirectUrl: paymentStartUrl(body.provider!, startToken) }
      } else await createOfflinePayments(payable, { buyerOrgId: buyer._id, orderId: order._id, checkoutId: c._id, createdBy: { id: ctx.userId, name: ctx.name } }, session)
    }

    // Remove checked-out lines from the cart.
    if (!opts.approvedPoId) await Cart.updateOne({ buyerOrgId: buyer._id }, { $pull: { items: { productId: { $in: c.items.map((i) => i.productId) } } } }, { session })

    const out = {
      checkoutId: String(c._id), purchaseOrderNumber: poNumber,
      status: rule ? "pending_approval" : payment ? "awaiting_payment" : "placed",
      orders: sellerOrders.map((so) => ({ id: String(so._id), number: so.number, supplierName: so.seller?.name ?? "", total: toMajor(so.total), status: so.status })),
      payment, total: toMajor(grand),
    }
    c.purchaseOrderId = po._id
    c.orderId = order._id
    c.result = out
    await c.save({ session })
    await appendAudit({ actor: actorOf(ctx), action: "order.placed", entity: { type: "order", id: String(order._id), label: orderNumber }, changes: [{ field: "total", from: null, to: grand / 100 }, { field: "paymentMethod", from: null, to: body.paymentMethod }, { field: "approval", from: null, to: !!rule }], ip: ctx.ip }, session)
    return { ...out, _approvers: rule ? rule.levels[0]?.approverUserIds.map(String) ?? [] : [], _sellerIds: sellerOrders.map((s) => ({ org: String(s.sellerOrgId), number: s.number, id: String(s._id) })) }
  })

  // Side effects after commit.
  const { _approvers, _sellerIds, ...dto } = result as typeof result & { _approvers?: string[]; _sellerIds?: { org: string; number: string; id: string }[] }
  try {
    if (_approvers?.length) await notifyUsers(_approvers, { event: "po.approval", title: `Approval needed: ${dto.purchaseOrderNumber}`, body: `A purchase of NPR ${dto.total} needs your approval.`, link: `/account/purchase-orders` })
    else for (const s of _sellerIds ?? []) await notifyOrg(s.org, { event: "order.new", title: `New order ${s.number}`, body: `${buyer.legalName} placed an order.`, link: `/orders/${s.id}` }, "orders:read")
  } catch (e) { logger.warn({ err: e }, "post-place notification failed") }
  void settings
  return dto
}

/** After approval of a checkout-sourced PO: release sub-orders to suppliers and open payment. */
export async function releaseApprovedOrder(poId: Types.ObjectId | string, session: ClientSession) {
  const po = await PurchaseOrder.findById(poId).session(session)
  if (!po?.orderId) return
  const sos = await SellerOrder.find({ orderId: po.orderId, status: "pending_approval" }).session(session)
  for (const so of sos) {
    so.status = "pending"
    await so.save({ session })
    await OrderEvent.create([{ sellerOrderId: so._id, orderId: so.orderId, status: "pending", note: "Approved by buyer", actor: { name: "Buyer approval", side: "buyer" } }], { session })
    await StockReservation.updateMany({ sellerOrderId: so._id, status: "committed" }, { $set: { expiresAt: new Date(Date.now() + 30 * 864e5) } }, { session })
  }
  await Order.updateOne({ _id: po.orderId }, { status: "pending", awaitingApproval: false }, { session })
  const payable = sos.filter((s) => !s.creditUsed)
  if (payable.length) {
    if (payable[0].paymentMethod === "gateway") {
      // The buyer still has to pay online: mint a start token (without one the payment could never be opened) for the
      // provider chosen at checkout, and surface it on the checkout result page.
      const order = await Order.findById(po.orderId).select("paymentProvider").session(session)
      const provider = order?.paymentProvider === "khalti" ? "khalti" : "esewa"
      const startToken = randomToken(24)
      await Payment.create([{ startToken, reference: await nextNumber("PAY", session), gateway: provider, type: "order_payment", buyerOrgId: po.buyerOrgId, orderId: po.orderId, sellerOrderIds: payable.map((s) => s._id), checkoutId: po.checkoutId, amount: payable.reduce((s, x) => s + x.total, 0), status: "pending" }], { session })
      if (po.checkoutId) await CheckoutSession.updateOne({ _id: po.checkoutId }, { $set: { "result.status": "awaiting_payment", "result.payment": { redirectUrl: paymentStartUrl(provider, startToken) } } }, { session })
    } else await createOfflinePayments(payable, { buyerOrgId: po.buyerOrgId, orderId: po.orderId, checkoutId: po.checkoutId }, session)
  }
  return sos
}

/** Rejected approval: cancel sub-orders, release stock and credit. */
export async function cancelUnapprovedOrder(poId: Types.ObjectId | string, reason: string, session: ClientSession) {
  const po = await PurchaseOrder.findById(poId).session(session)
  if (!po?.orderId) return
  const sos = await SellerOrder.find({ orderId: po.orderId, status: "pending_approval" }).session(session)
  for (const so of sos) {
    await releaseReservations({ sellerOrderId: so._id }, session)
    if (so.creditUsed) await CreditAccount.updateOne({ sellerOrgId: so.sellerOrgId, buyerOrgId: so.buyerOrgId }, { $inc: { used: -so.total } }, { session })
    so.status = "cancelled"
    await so.save({ session })
    await OrderEvent.create([{ sellerOrderId: so._id, orderId: so.orderId, status: "cancelled", note: `Approval rejected: ${reason}`, actor: { name: "Buyer approval", side: "buyer" } }], { session })
  }
  await Order.updateOne({ _id: po.orderId }, { status: "cancelled", awaitingApproval: false }, { session })
}

export const _internal = { shippingCost, SHIPPING, oid, Member }
