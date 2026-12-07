// Must come first: registers the global serialization plugin (id, money, private fields) before schemas compile.
import "../../lib/mongo.js"
import mongoose, { Schema } from "mongoose"
import { AddressSchema } from "../identity/models.js"

const WarehouseSchema = new Schema({
  orgId: { type: Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
  name: { type: String, required: true }, code: { type: String, required: true },
  address: { type: AddressSchema, required: true },
  coldChain: { type: Boolean, default: false }, coldChainVerified: { type: Boolean, default: false }, lastInspectionAt: Date,
  managerId: { type: Schema.Types.ObjectId, ref: "User" },
  status: { type: String, enum: ["active", "inactive", "suspended"], default: "active" },
}, { timestamps: true })
WarehouseSchema.index({ orgId: 1, code: 1 }, { unique: true })
export const Warehouse = mongoose.model("Warehouse", WarehouseSchema)

/**
 * Batch-level stock. Invariant (enforced by conditional updates):
 *   reserved + quarantined + damaged ≤ quantity
 * Sellable = quantity − reserved − quarantined − damaged, only when status = available and not expired.
 */
const BatchSchema = new Schema({
  orgId: { type: Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
  productId: { type: Schema.Types.ObjectId, ref: "Product", required: true },
  variantId: Schema.Types.ObjectId,
  warehouseId: { type: Schema.Types.ObjectId, ref: "Warehouse", required: true },
  batchNumber: { type: String, required: true, trim: true },
  manufacturedAt: { type: Date, required: true },
  expiresAt: { type: Date, required: true },
  quantity: { type: Number, required: true, min: 0 },
  reserved: { type: Number, default: 0, min: 0 },
  quarantined: { type: Number, default: 0, min: 0 },
  damaged: { type: Number, default: 0, min: 0 },
  returned: { type: Number, default: 0, min: 0 },
  costPrice: { type: Number, money: true },
  status: { type: String, enum: ["available", "quarantined", "recalled", "expired", "damaged"], default: "available", index: true },
  reference: String,
}, { timestamps: true })
BatchSchema.index({ productId: 1, status: 1, expiresAt: 1 })
BatchSchema.index({ orgId: 1, productId: 1, warehouseId: 1, batchNumber: 1 }, { unique: true })
BatchSchema.virtual("available").get(function () {
  if (this.status !== "available" || this.expiresAt <= new Date()) return 0
  return Math.max(0, this.quantity - this.reserved - this.quarantined - this.damaged)
})
BatchSchema.virtual("daysToExpiry").get(function () { return Math.floor((this.expiresAt.getTime() - Date.now()) / 864e5) })
BatchSchema.index({ status: 1, expiresAt: 1 })  // batch-expiry job
BatchSchema.index({ orgId: 1, status: 1, expiresAt: 1 })  // alerts & FEFO
export const Batch = mongoose.model("Batch", BatchSchema)

const MovementSchema = new Schema({
  orgId: { type: Schema.Types.ObjectId, required: true, index: true },
  type: { type: String, required: true },
  batchId: { type: Schema.Types.ObjectId, ref: "Batch", required: true, index: true },
  productId: { type: Schema.Types.ObjectId, ref: "Product", required: true },
  warehouseId: { type: Schema.Types.ObjectId, ref: "Warehouse", required: true },
  quantity: { type: Number, required: true },
  balanceAfter: Number,
  reference: { type: { type: String }, id: String, number: String },
  reason: String,
  performedBy: { id: String, name: String },
}, { timestamps: { createdAt: true, updatedAt: false } })
MovementSchema.index({ orgId: 1, createdAt: -1 })
export const Movement = mongoose.model("InventoryMovement", MovementSchema)

const ReservationSchema = new Schema({
  sellerOrgId: { type: Schema.Types.ObjectId, required: true, index: true },
  buyerOrgId: { type: Schema.Types.ObjectId, required: true },
  checkoutId: { type: Schema.Types.ObjectId, index: true },
  sellerOrderId: { type: Schema.Types.ObjectId, index: true },
  batchId: { type: Schema.Types.ObjectId, ref: "Batch", required: true },
  productId: { type: Schema.Types.ObjectId, required: true },
  /** Pack/variant the units were reserved for (lines are matched on product AND variant). */
  variantId: Schema.Types.ObjectId,
  quantity: { type: Number, required: true, min: 1 },
  status: { type: String, enum: ["held", "committed", "released", "consumed"], default: "held", index: true },
  expiresAt: { type: Date, required: true, index: true },
}, { timestamps: true })
ReservationSchema.index({ status: 1, expiresAt: 1 })  // reservation sweep
ReservationSchema.index({ batchId: 1, status: 1 })  // recalls & expiry
export const StockReservation = mongoose.model("StockReservation", ReservationSchema)

const TransferSchema = new Schema({
  orgId: { type: Schema.Types.ObjectId, required: true, index: true },
  number: { type: String, required: true, unique: true },
  fromWarehouseId: { type: Schema.Types.ObjectId, ref: "Warehouse", required: true },
  toWarehouseId: { type: Schema.Types.ObjectId, ref: "Warehouse", required: true },
  items: [{ _id: false, batchId: Schema.Types.ObjectId, destBatchId: Schema.Types.ObjectId, batchNumber: String, productName: String, quantity: Number }],
  status: { type: String, enum: ["draft", "in_transit", "received", "cancelled"], default: "draft" },
  notes: String,
  createdBy: { id: String, name: String },
}, { timestamps: true })
export const StockTransfer = mongoose.model("StockTransfer", TransferSchema)

/** Daily reorder report per seller (one per Nepal business day; regenerating the same day replaces it). */
const StockReportSchema = new Schema({
  orgId: { type: Schema.Types.ObjectId, required: true },
  date: { type: String, required: true }, // YYYY-MM-DD, Asia/Kathmandu
  generatedAt: { type: Date, required: true },
  trigger: { type: String, enum: ["schedule", "manual"], default: "schedule" },
  generatedBy: { id: String, name: String },
  counts: { products: Number, low: Number, out: Number, pendingUnits: Number, suggestedUnits: Number },
  items: [{ _id: false, productId: Schema.Types.ObjectId, name: String, sku: String, strength: String, onHand: Number, reserved: Number, available: Number, pendingOrders: Number, openOrders: Number, threshold: Number, level: { type: String, enum: ["low", "out"] }, suggestedReorder: Number }],
}, { timestamps: true })
StockReportSchema.index({ orgId: 1, date: -1 }, { unique: true })
export const StockReport = mongoose.model("StockReport", StockReportSchema)
