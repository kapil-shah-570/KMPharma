import { AppError, invalidState, notFound } from "../../lib/errors.js"
import { withTransaction } from "../../lib/mongo.js"
import { paginate, type ListSpec } from "../../lib/query.js"
import { actorOf, type Ctx } from "../../middleware/context.js"
import { appendAudit } from "../audit/audit.model.js"
import { nextNumber } from "../common/counter.model.js"
import { assertOwnFiles, fileRefs, shareFiles } from "../files/files.service.js"
import { Product } from "../catalog/catalog.models.js"
import { Warehouse } from "../inventory/inventory.models.js"
import { consumeReservation } from "../inventory/stock.service.js"
import { notifyAdmins, notifyOrg } from "../notifications/notify.js"
import { OrderEvent, SellerOrder } from "./order.models.js"
import { emitTo, rooms } from "../../sockets/io.js"
import { assertNotOnHold, assertShippable, markDelivered, sellerOrder } from "./order.service.js"
import { DeliveryPartner, Shipment } from "./shipment.model.js"

type Sh = InstanceType<typeof Shipment>

const COLD_RANGE: Record<string, { minC: number; maxC: number }> = { refrigerated: { minC: 2, maxC: 8 }, frozen: { minC: -25, maxC: -15 }, cool: { minC: 8, maxC: 15 } }

/** Allowed shipment status transitions. */
const NEXT: Record<string, string[]> = {
  created: ["picked", "in_transit", "failed"],
  picked: ["in_transit", "failed"],
  in_transit: ["out_for_delivery", "delivered", "failed", "returned"],
  out_for_delivery: ["delivered", "failed", "returned"],
  failed: ["in_transit", "returned"],
}

export async function shipmentDTO(s: Sh) {
  const refs = await fileRefs([...(s.documentIds ?? []), ...(s.proofOfDelivery?.fileIds ?? [])])
  const pod = s.proofOfDelivery?.receivedBy ? { receivedBy: s.proofOfDelivery.receivedBy, photo: s.proofOfDelivery.fileIds?.[0] ? refs.get(String(s.proofOfDelivery.fileIds[0])) : undefined, deliveredAt: s.proofOfDelivery.deliveredAt } : undefined
  return {
    id: String(s._id), number: s.number, order: { id: String(s.order?.id), number: s.order?.number }, buyer: { id: String(s.buyer?.id), name: s.buyer?.name },
    warehouse: { id: String(s.warehouse?.id), name: s.warehouse?.name }, deliveryPartner: s.deliveryPartner?.id ? { id: String(s.deliveryPartner.id), name: s.deliveryPartner.name } : undefined,
    trackingNumber: s.trackingNumber, items: s.items.map((i) => ({ orderItemId: String(i.orderItemId), productName: i.productName, batchNumber: i.batchNumber, expiresAt: i.expiresAt, quantity: i.quantity })),
    coldChain: s.coldChain, tempRange: s.tempRange, status: s.status, excursion: s.excursion,
    temperatureLogs: s.temperatureLogs, proofOfDelivery: pod,
    currentLocation: s.currentLocation?.at ? s.currentLocation : undefined, eta: s.eta, route: (s.route ?? []).slice(-100),
    documents: (s.documentIds ?? []).map((id) => refs.get(String(id))).filter(Boolean),
    events: s.events, createdAt: s.createdAt,
  }
}

const LIST: ListSpec = {
  search: ["number", "trackingNumber", "order.number", "buyer.name"],
  sort: { createdAt: "createdAt", status: "status" }, defaultSort: "-createdAt",
  filters: { status: { path: "status" }, coldChain: { path: "coldChain", type: "bool" }, warehouseId: { path: "warehouse.id", type: "id" }, deliveryPartnerId: { path: "deliveryPartner.id", type: "id" }, orderId: { path: "sellerOrderId", type: "id" }, excursion: { path: "excursion", type: "bool" } },
  dateField: "createdAt",
}

export async function listShipments(scope: Record<string, unknown>, q: Record<string, unknown>) {
  const r = await paginate(Shipment, q, LIST, scope)
  return { items: await Promise.all(r.items.map(shipmentDTO)), meta: r.meta }
}

export async function getShipment(ctx: Ctx, id: string) {
  const s = await Shipment.findOne({ _id: id, sellerOrgId: ctx.orgId })
  if (!s) throw notFound("Shipment")
  return s
}

export interface CreateShipment { orderId: string; warehouseId: string; items: { orderItemId: string; quantity: number }[]; deliveryPartnerId?: string; trackingNumber?: string; coldChain: boolean; documentIds: string[]; notes?: string }

/**
 * Creates a (partial) shipment. Units are taken from the order's committed allocations in that warehouse, FEFO,
 * and consumed from stock (quantity and reserved both decrease) in the same transaction.
 */
export async function createShipment(ctx: Ctx, body: CreateShipment) {
  await assertOwnFiles(ctx, body.documentIds)
  const out = await withTransaction(async (s) => {
    const so = await sellerOrder(ctx, body.orderId, s)
    assertShippable(so)
    await assertNotOnHold(so, s)
    const wh = await Warehouse.findOne({ _id: body.warehouseId, orgId: ctx.orgId, status: "active" }).session(s)
    if (!wh) throw notFound("Warehouse")
    if (ctx.warehouseIds.length && !ctx.warehouseIds.includes(String(wh._id))) throw new AppError("FORBIDDEN", "You cannot ship from this warehouse")
    const partner = body.deliveryPartnerId ? await DeliveryPartner.findOne({ _id: body.deliveryPartnerId, $or: [{ orgId: ctx.orgId }, { orgId: null }], status: "active" }).session(s) : null
    if (body.deliveryPartnerId && !partner) throw notFound("Delivery partner")

    const products = await Product.find({ _id: { $in: so.items.map((i) => i.productId) } }).select("storage").session(s)
    const needsCold = products.some((p) => ["refrigerated", "frozen"].includes(p.storage?.condition ?? ""))
    if (needsCold && !body.coldChain) throw new AppError("VALIDATION_ERROR", "This order contains cold-chain products; enable cold chain")
    if (needsCold && partner && !partner.coldChainCapable) throw new AppError("VALIDATION_ERROR", `${partner.name} is not cold-chain capable`)
    const cond = products.map((p) => p.storage?.condition ?? "").find((c) => COLD_RANGE[c])

    const shipItems: Sh["items"] = [] as unknown as Sh["items"]
    const consumeIds: string[] = []
    for (const line of body.items) {
      const item = so.items.id(line.orderItemId)
      if (!item) throw notFound("Order item")
      const remaining = item.quantity + item.freeQty - item.fulfilledQty
      if (line.quantity > remaining) throw new AppError("VALIDATION_ERROR", `${item.product?.name}: only ${remaining} units left to ship`)
      let need = line.quantity
      const allocs = item.allocations.filter((a) => String(a.warehouseId) === String(wh._id)).sort((a, b) => +new Date(a.expiresAt!) - +new Date(b.expiresAt!))
      for (const a of allocs) {
        if (need <= 0) break
        if (a.quantity! > need) throw new AppError("VALIDATION_ERROR", `${item.product?.name}: partial batch shipments must match allocated batch quantities (${a.batchNumber}: ${a.quantity}). Re-allocate first.`)
        consumeIds.push(String(a.reservationId))
        shipItems.push({ orderItemId: item._id, productId: item.productId, productName: item.product?.name, batchId: a.batchId, batchNumber: a.batchNumber, expiresAt: a.expiresAt, quantity: a.quantity })
        need -= a.quantity!
      }
      if (need > 0) throw new AppError("INSUFFICIENT_STOCK", `${item.product?.name}: not enough allocated stock in ${wh.name}`)
      item.fulfilledQty += line.quantity
      // shipped allocations are removed from the open allocation list
      item.allocations = item.allocations.filter((a) => !consumeIds.includes(String(a.reservationId))) as typeof item.allocations
    }
    const number = await nextNumber("SHP", s)
    await consumeReservation(consumeIds, { id: ctx.userId, name: ctx.name }, { type: "shipment", id: number, number }, s)
    const [sh] = await Shipment.create([{
      number, sellerOrgId: ctx.orgId, buyerOrgId: so.buyerOrgId, sellerOrderId: so._id, order: { id: so._id, number: so.number }, buyer: { id: so.buyerOrgId, name: so.buyer?.name },
      warehouse: { id: wh._id, name: wh.name }, deliveryPartner: partner ? { id: partner._id, name: partner.name } : undefined, trackingNumber: body.trackingNumber,
      items: shipItems, coldChain: body.coldChain, tempRange: body.coldChain ? COLD_RANGE[cond ?? "refrigerated"] : undefined, documentIds: body.documentIds, notes: body.notes,
      events: [{ status: "created", note: body.notes }],
    }], { session: s })
    const allShipped = so.items.every((i) => i.fulfilledQty >= i.quantity + i.freeQty)
    so.status = allShipped ? "shipped" : "partially_fulfilled"
    await so.save({ session: s })
    await OrderEvent.create([{ sellerOrderId: so._id, orderId: so.orderId, status: so.status, note: `Shipment ${number} created`, actor: { id: ctx.userId, name: ctx.name, side: "seller" } }], { session: s })
    await appendAudit({ actor: actorOf(ctx), action: "shipment.created", entity: { type: "shipment", id: String(sh._id), label: number }, ip: ctx.ip }, s)
    return sh
  })
  if (body.documentIds.length) await shareFiles(body.documentIds, String(out.buyerOrgId), ctx.orgId)
  await notifyOrg(String(out.buyerOrgId), { event: "shipment.updated", title: `Order ${out.order?.number} shipped`, body: `Shipment ${out.number}${out.trackingNumber ? `, tracking ${out.trackingNumber}` : ""}`, link: `/account/orders/${out.sellerOrderId}` }).catch(() => undefined)
  return shipmentDTO(out)
}

export async function updateShipmentStatus(ctx: Ctx, id: string, body: { status: string; location?: string; note?: string; proofOfDelivery?: { receivedBy: string; fileIds: string[] } }) {
  if (body.proofOfDelivery) await assertOwnFiles(ctx, body.proofOfDelivery.fileIds)
  const sh = await withTransaction(async (s) => {
    const sh = await Shipment.findOne({ _id: id, sellerOrgId: ctx.orgId }).session(s)
    if (!sh) throw notFound("Shipment")
    if (!NEXT[sh.status]?.includes(body.status)) throw invalidState(`Cannot move shipment from ${sh.status} to ${body.status}`)
    if (body.status === "delivered" && !body.proofOfDelivery?.receivedBy) throw new AppError("VALIDATION_ERROR", "Proof of delivery is required", [{ field: "proofOfDelivery.receivedBy", message: "Required" }])
    sh.status = body.status as Sh["status"]
    sh.events.push({ status: body.status, location: body.location, note: body.note, createdAt: new Date() })
    if (body.location) sh.currentLocation = { ...(sh.currentLocation ?? {}), label: body.location, at: new Date() } as never
    if (body.status === "delivered") {
      sh.deliveredAt = new Date()
      sh.proofOfDelivery = { receivedBy: body.proofOfDelivery!.receivedBy, fileIds: body.proofOfDelivery!.fileIds as never, deliveredAt: sh.deliveredAt }
    }
    await sh.save({ session: s })
    if (body.status === "delivered") {
      const so = await sellerOrder(ctx, String(sh.sellerOrderId), s)
      const all = await Shipment.find({ sellerOrderId: so._id }).session(s)
      if (all.every((x) => x.status === "delivered")) await markDelivered(so, { id: ctx.userId, name: ctx.name, side: "seller" }, s)
    }
    return sh
  })
  if (body.proofOfDelivery?.fileIds.length) await shareFiles(body.proofOfDelivery.fileIds, String(sh.buyerOrgId), ctx.orgId)
  emitShipment(sh, "shipment:updated")
  if (body.status === "delivered") {
    // Delivery issues the tax invoice for credit / cash orders: bill it (no-op if already sent at payment time).
    const so = await SellerOrder.findById(sh.sellerOrderId).select("invoiceId")
    if (so?.invoiceId) { const { sendBill } = await import("../finance/billing.service.js"); await sendBill(String(so.invoiceId), "issued") }
  }
  await notifyOrg(String(sh.buyerOrgId), { event: "shipment.updated", title: `Shipment ${sh.number}: ${body.status.replace(/_/g, " ")}`, body: body.note ?? "", link: `/account/orders/${sh.sellerOrderId}` }).catch(() => undefined)
  return shipmentDTO(sh)
}

/** Cold-chain log. Out-of-range readings flag an excursion and alert seller + admins. */
export async function logTemperature(ctx: Ctx, id: string, body: { tempC: number; recordedAt: Date }) {
  const sh = await getShipment(ctx, id)
  if (!sh.coldChain) throw invalidState("Temperature logs apply to cold-chain shipments only")
  if (body.recordedAt > new Date(Date.now() + 5 * 60_000)) throw new AppError("VALIDATION_ERROR", "Reading time cannot be in the future")
  const r = sh.tempRange ?? { minC: 2, maxC: 8 }
  const within = body.tempC >= (r.minC ?? 2) && body.tempC <= (r.maxC ?? 8)
  sh.temperatureLogs.push({ recordedAt: body.recordedAt, tempC: body.tempC, withinRange: within, recordedBy: ctx.name })
  if (!within && !sh.excursion) {
    sh.excursion = true
    sh.events.push({ status: sh.status, note: `Temperature excursion: ${body.tempC}°C (allowed ${r.minC}–${r.maxC}°C)`, createdAt: new Date() })
    await notifyAdmins({ event: "compliance.notice", title: `Cold-chain excursion on ${sh.number}`, body: `${body.tempC}°C recorded`, link: `/logistics/shipments/${sh._id}`, critical: true }, "logistics:read").catch(() => undefined)
    await notifyOrg(String(sh.buyerOrgId), { event: "shipment.updated", title: `Temperature excursion on ${sh.number}`, body: "Inspect goods on arrival; you may refuse affected items.", critical: true }).catch(() => undefined)
  }
  await sh.save()
  return shipmentDTO(sh)
}

/* ------------------------------- Live tracking ------------------------------- */
const TRACKABLE = ["picked", "in_transit", "out_for_delivery", "failed"]

/** Pushes a live update to the buyer (and seller) organizations' sockets and to anyone watching this shipment. */
function emitShipment(sh: Sh, event: "shipment:location" | "shipment:updated") {
  const payload = { shipmentId: String(sh._id), sellerOrderId: String(sh.sellerOrderId), status: sh.status, currentLocation: sh.currentLocation?.at ? sh.currentLocation : undefined, eta: sh.eta }
  emitTo(rooms.org(String(sh.buyerOrgId)), event, payload)
  emitTo(rooms.org(String(sh.sellerOrgId)), event, payload)
}

/**
 * Seller / driver shares where the package is: GPS coordinates (from the browser) and/or a place name, and an ETA.
 * Every update is appended to the route (last 500 points) and pushed live to the buyer.
 */
export async function updateShipmentLocation(ctx: Ctx, id: string, body: { lat?: number; lng?: number; label?: string; eta?: Date }) {
  const sh = await getShipment(ctx, id)
  if (!TRACKABLE.includes(sh.status)) throw invalidState(`Location can be shared while the shipment is picked up or in transit (it is ${sh.status.replace(/_/g, " ")})`)
  if ((body.lat == null) !== (body.lng == null)) throw new AppError("VALIDATION_ERROR", "Send both latitude and longitude")
  if (body.lat == null && !body.label && !body.eta) throw new AppError("VALIDATION_ERROR", "Share a position, a place name or an ETA")
  const at = new Date()
  const prev = sh.currentLocation
  const point = { lat: body.lat ?? prev?.lat ?? undefined, lng: body.lng ?? prev?.lng ?? undefined, label: body.label ?? prev?.label ?? undefined, at }
  const push: Record<string, unknown> = {}
  if (body.lat != null || body.label) push.route = { $each: [point], $slice: -500 }
  // A new place name is also worth a line on the buyer's timeline (raw GPS pings are not).
  if (body.label && body.label !== prev?.label) push.events = { status: sh.status, location: body.label, note: "Location update", createdAt: at }
  const update = { $set: { currentLocation: point, ...(body.eta ? { eta: body.eta } : {}) }, ...(Object.keys(push).length ? { $push: push } : {}) }
  const fresh = await Shipment.findOneAndUpdate({ _id: sh._id, sellerOrgId: ctx.orgId }, update, { new: true })
  if (!fresh) throw notFound("Shipment")
  emitShipment(fresh, "shipment:location")
  return shipmentDTO(fresh)
}

/** Buyer view of one shipment for the live tracking page. */
export async function buyerTracking(ctx: Ctx, id: string) {
  const sh = await Shipment.findOne({ _id: id, buyerOrgId: ctx.orgId })
  if (!sh) throw notFound("Shipment")
  const so = await SellerOrder.findById(sh.sellerOrderId).select("number seller shippingAddress branch")
  // Branch-scoped staff only see their branches' deliveries.
  if (ctx.branchIds.length && !ctx.branchIds.includes(String(so?.branch?.id))) throw notFound("Shipment")
  const lastTemp = sh.temperatureLogs?.[sh.temperatureLogs.length - 1]
  return {
    id: String(sh._id), number: sh.number, status: sh.status, trackingNumber: sh.trackingNumber, carrier: sh.deliveryPartner?.name,
    order: { id: String(sh.sellerOrderId), number: so?.number ?? sh.order?.number }, supplier: so?.seller?.name,
    from: sh.warehouse?.name, to: so?.shippingAddress ? [so.shippingAddress.line1, so.shippingAddress.city, so.shippingAddress.district].filter(Boolean).join(", ") : so?.branch?.name,
    currentLocation: sh.currentLocation?.at ? sh.currentLocation : undefined, eta: sh.eta, route: (sh.route ?? []).slice(-200),
    events: sh.events, coldChain: sh.coldChain, lastTemperature: lastTemp ? { tempC: lastTemp.tempC, withinRange: lastTemp.withinRange, recordedAt: lastTemp.recordedAt } : undefined,
    items: sh.items.map((i) => ({ productName: i.productName, batchNumber: i.batchNumber, quantity: i.quantity })),
    deliveredAt: sh.deliveredAt, receiptConfirmed: !!sh.receiptConfirmedAt, createdAt: sh.createdAt,
  }
}
