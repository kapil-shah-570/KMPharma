import type { ClientSession, Types } from "mongoose"
import { AppError } from "../../lib/errors.js"
import { Batch, Movement, StockReservation } from "./inventory.models.js"

export interface Allocation { batchId: string; batchNumber: string; expiresAt: Date; warehouseId: string; quantity: number }
interface Actor { id: string; name: string }

/** Sellable predicate as a Mongo filter (used for queries and conditional updates). */
export const sellableFilter = (now = new Date(), minExpiry?: Date) => ({ status: "available", expiresAt: { $gt: minExpiry ?? now } })

/**
 * Reserve `qty` of a product using FEFO across sellable batches.
 * Each batch decrement is a conditional atomic update: it only succeeds if, at that instant,
 * quantity − reserved − quarantined − damaged ≥ take. Run inside a transaction so partial reservations roll back.
 */
export async function reserveFefo(params: {
  sellerOrgId: string; buyerOrgId: string; productId: string; variantId?: string; quantity: number; minShelfLifeDays: number
  checkoutId?: string; sellerOrderId?: string; expiresAt: Date; warehouseIds?: string[]; session: ClientSession
}): Promise<Allocation[]> {
  const minExpiry = new Date(Date.now() + params.minShelfLifeDays * 864e5)
  const candidates = await Batch.find({
    orgId: params.sellerOrgId, productId: params.productId, ...(params.variantId ? { variantId: params.variantId } : {}),
    ...(params.warehouseIds?.length ? { warehouseId: { $in: params.warehouseIds } } : {}), ...sellableFilter(new Date(), minExpiry),
  }).sort({ expiresAt: 1, createdAt: 1 }).session(params.session)
  let remaining = params.quantity
  const out: Allocation[] = []
  for (const b of candidates) {
    if (remaining <= 0) break
    const free = b.quantity - b.reserved - b.quarantined - b.damaged
    const take = Math.min(free, remaining)
    if (take <= 0) continue
    const res = await Batch.updateOne(
      { _id: b._id, status: "available", expiresAt: { $gt: minExpiry }, $expr: { $gte: [{ $subtract: ["$quantity", { $add: ["$reserved", "$quarantined", "$damaged"] }] }, take] } },
      { $inc: { reserved: take } },
      { session: params.session },
    )
    if (res.modifiedCount !== 1) continue // lost a race on this batch; try the next one
    await StockReservation.create([{ sellerOrgId: params.sellerOrgId, buyerOrgId: params.buyerOrgId, checkoutId: params.checkoutId, sellerOrderId: params.sellerOrderId, batchId: b._id, productId: params.productId, variantId: params.variantId, quantity: take, expiresAt: params.expiresAt }], { session: params.session })
    out.push({ batchId: String(b._id), batchNumber: b.batchNumber, expiresAt: b.expiresAt, warehouseId: String(b.warehouseId), quantity: take })
    remaining -= take
  }
  if (remaining > 0) {
    // All-or-nothing per line: undo partial takes so callers that continue the transaction don't leak reservations.
    for (const a of out) {
      await Batch.updateOne({ _id: a.batchId, reserved: { $gte: a.quantity } }, { $inc: { reserved: -a.quantity } }, { session: params.session })
    }
    await StockReservation.deleteMany({ batchId: { $in: out.map((a) => a.batchId) }, productId: params.productId, status: "held", ...(params.checkoutId ? { checkoutId: params.checkoutId } : {}), ...(params.sellerOrderId ? { sellerOrderId: params.sellerOrderId } : {}) }, { session: params.session })
    throw new AppError("INSUFFICIENT_STOCK", `Only ${params.quantity - remaining} units available with the required shelf life`)
  }
  return out
}

/** Release held reservations (cancelled checkout / expired hold / cancelled order). Idempotent. */
export async function releaseReservations(filter: { checkoutId?: string | Types.ObjectId; sellerOrderId?: string | Types.ObjectId }, session?: ClientSession) {
  const held = await StockReservation.find({ ...filter, status: { $in: ["held", "committed"] } }).session(session ?? null)
  for (const r of held) {
    const upd = await StockReservation.updateOne({ _id: r._id, status: r.status }, { $set: { status: "released" } }, { session })
    if (upd.modifiedCount === 1) await Batch.updateOne({ _id: r.batchId, reserved: { $gte: r.quantity } }, { $inc: { reserved: -r.quantity } }, { session })
  }
  return held.length
}

/** On dispatch: reserved units leave the warehouse (quantity and reserved both decrease). */
export async function consumeReservation(reservationIds: string[], actor: Actor, ref: { type: string; id: string; number?: string }, session: ClientSession) {
  for (const id of reservationIds) {
    const r = await StockReservation.findOneAndUpdate({ _id: id, status: { $in: ["held", "committed"] } }, { $set: { status: "consumed" } }, { session, new: true })
    if (!r) continue
    const b = await Batch.findOneAndUpdate({ _id: r.batchId, reserved: { $gte: r.quantity }, quantity: { $gte: r.quantity } }, { $inc: { reserved: -r.quantity, quantity: -r.quantity } }, { session, new: true })
    if (!b) throw new AppError("INVALID_STATE", "Reservation no longer backed by stock")
    await Movement.create([{ orgId: b.orgId, type: "sale_allocation", batchId: b._id, productId: b.productId, warehouseId: b.warehouseId, quantity: -r.quantity, balanceAfter: b.quantity, reference: ref, performedBy: actor }], { session })
  }
}

/** Generic stock adjustment with invariant checks and movement logging. */
export async function adjustBatch(params: {
  orgId: string; batchId: string; type: "increase" | "decrease" | "damage" | "quarantine" | "release_quarantine" | "return"; quantity: number; reason: string; actor: Actor; session?: ClientSession
}) {
  const q = params.quantity
  const freeExpr = { $subtract: ["$quantity", { $add: ["$reserved", "$quarantined", "$damaged"] }] }
  // Returns may land on recalled/expired batches (that is exactly when goods come back); they only ever go to quarantine.
  const base = { _id: params.batchId, orgId: params.orgId, ...(params.type === "return" ? {} : { status: { $nin: ["recalled", "expired"] } }) }
  const ops = {
    increase: { filter: base, update: { $inc: { quantity: q } }, delta: q, mtype: "adjustment" },
    decrease: { filter: { ...base, $expr: { $gte: [freeExpr, q] } }, update: { $inc: { quantity: -q } }, delta: -q, mtype: "adjustment" },
    damage: { filter: { ...base, $expr: { $gte: [freeExpr, q] } }, update: { $inc: { damaged: q } }, delta: 0, mtype: "damage" },
    quarantine: { filter: { ...base, $expr: { $gte: [freeExpr, q] } }, update: { $inc: { quarantined: q } }, delta: 0, mtype: "quarantine" },
    release_quarantine: { filter: { ...base, quarantined: { $gte: q } }, update: { $inc: { quarantined: -q } }, delta: 0, mtype: "release_quarantine" },
    // Returned goods are added AND quarantined: never directly sellable.
    return: { filter: base, update: { $inc: { quantity: q, quarantined: q, returned: q } }, delta: q, mtype: "return" },
  }[params.type]
  const b = await Batch.findOneAndUpdate(ops.filter, ops.update, { new: true, session: params.session })
  if (!b) throw new AppError("INSUFFICIENT_STOCK", "Adjustment exceeds available stock or batch is blocked")
  if (b.quarantined > 0 && b.quarantined === b.quantity && b.status === "available") { b.status = "quarantined"; await b.save({ session: params.session }) }
  if (params.type === "release_quarantine" && b.status === "quarantined" && b.quarantined < b.quantity) { b.status = "available"; await b.save({ session: params.session }) }
  await Movement.create([{ orgId: params.orgId, type: ops.mtype, batchId: b._id, productId: b.productId, warehouseId: b.warehouseId, quantity: params.type === "decrease" || params.type === "damage" || params.type === "quarantine" ? -q : q, balanceAfter: b.quantity, reason: params.reason, performedBy: params.actor }], { session: params.session })
  return b
}

/** Sellable units per product for a seller (used for listing badges; advisory only). */
export async function availableByProduct(productIds: (string | Types.ObjectId)[]) {
  if (!productIds.length) return new Map<string, number>()
  const rows = await Batch.aggregate([
    { $match: { productId: { $in: productIds.map((id) => (typeof id === "string" ? new (Batch.base.Types.ObjectId)(id) : id)) }, ...sellableFilter() } },
    { $group: { _id: "$productId", available: { $sum: { $max: [0, { $subtract: ["$quantity", { $add: ["$reserved", "$quarantined", "$damaged"] }] }] } } } },
  ])
  return new Map(rows.map((r: { _id: Types.ObjectId; available: number }) => [String(r._id), r.available]))
}
