// Must come first: registers the global serialization plugin (id, money, private fields) before schemas compile.
import "../../lib/mongo.js"
import mongoose, { Schema } from "mongoose"

const m = (required = false) => ({ type: Number, money: true, required, default: required ? undefined : 0 })

/* ------------------------------- Cart ------------------------------- */
const CartSchema = new Schema({
  buyerOrgId: { type: Schema.Types.ObjectId, ref: "Organization", required: true, unique: true },
  items: [{ productId: { type: Schema.Types.ObjectId, ref: "Product", required: true }, variantId: Schema.Types.ObjectId, quantity: { type: Number, required: true, min: 1 }, addedBy: Schema.Types.ObjectId, lastUnitPrice: Number }],
}, { timestamps: true })
export const Cart = mongoose.model("Cart", CartSchema)

/* ------------------------------- Checkout session ------------------------------- */
const CheckoutSchema = new Schema({
  buyerOrgId: { type: Schema.Types.ObjectId, required: true, index: true },
  userId: { type: Schema.Types.ObjectId, required: true },
  branchId: Schema.Types.ObjectId,
  addressId: Schema.Types.ObjectId,
  items: [{ _id: false, productId: Schema.Types.ObjectId, variantId: Schema.Types.ObjectId, quantity: Number, sellerOrgId: Schema.Types.ObjectId }],
  shipping: { type: Schema.Types.Mixed, default: {} },
  notes: { type: Schema.Types.Mixed, default: {} },
  reservedUntil: { type: Date, required: true },
  status: { type: String, enum: ["open", "placed", "cancelled", "expired"], default: "open", index: true },
  purchaseOrderId: Schema.Types.ObjectId,
  orderId: Schema.Types.ObjectId,
  result: Schema.Types.Mixed,
}, { timestamps: true })
CheckoutSchema.index({ status: 1, reservedUntil: 1 })  // reservation sweep
CheckoutSchema.index({ buyerOrgId: 1, status: 1 })
export const CheckoutSession = mongoose.model("CheckoutSession", CheckoutSchema)

/* ------------------------------- Purchase order (buyer side) ------------------------------- */
const POSchema = new Schema({
  number: { type: String, required: true, unique: true },
  buyerOrgId: { type: Schema.Types.ObjectId, required: true, index: true },
  branchId: { type: Schema.Types.ObjectId, ref: "Branch", required: true },
  source: { type: String, enum: ["manual", "checkout", "rfq", "reorder"], default: "manual" },
  items: [{
    productId: { type: Schema.Types.ObjectId, ref: "Product", required: true }, variantId: Schema.Types.ObjectId, productName: String,
    supplierId: Schema.Types.ObjectId, supplierName: String, quantity: Number, unitPrice: m(), taxRate: Number, tax: m(), total: m(), receivedQty: { type: Number, default: 0 },
  }],
  subtotal: m(), tax: m(), total: m(),
  currency: { type: String, default: "NPR" },
  status: { type: String, enum: ["draft", "pending_approval", "approved", "rejected", "sent", "accepted", "partially_received", "received", "closed", "cancelled"], default: "draft", index: true },
  requiredBy: Date,
  notes: String,
  requestedBy: { id: String, name: String },
  approvals: [{ _id: false, level: Number, approverIds: [String], approver: { id: String, name: String }, decision: String, comment: String, decidedAt: Date }],
  amendments: [{ _id: false, version: Number, summary: String, by: String, createdAt: Date }],
  version: { type: Number, default: 1 },
  checkoutId: Schema.Types.ObjectId,
  orderId: Schema.Types.ObjectId,
  rfqId: Schema.Types.ObjectId,
  cancelReason: String,
}, { timestamps: true })
POSchema.index({ buyerOrgId: 1, createdAt: -1 })
export const PurchaseOrder = mongoose.model("PurchaseOrder", POSchema)

/* ------------------------------- Master order & seller sub-orders ------------------------------- */
const OrderSchema = new Schema({
  number: { type: String, required: true, unique: true },
  buyerOrgId: { type: Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
  purchaseOrderId: Schema.Types.ObjectId,
  checkoutId: Schema.Types.ObjectId,
  branchId: Schema.Types.ObjectId,
  subtotal: m(), discount: m(), tax: m(), shipping: m(), total: m(),
  currency: { type: String, default: "NPR" },
  paymentMethod: String,
  /** Gateway chosen at checkout (esewa/khalti); used to open payment once an approval-held order is released. */
  paymentProvider: String,
  paymentStatus: { type: String, enum: ["unpaid", "partially_paid", "paid", "refunded", "credit", "failed"], default: "unpaid" },
  status: { type: String, default: "pending", index: true },
  awaitingApproval: { type: Boolean, default: false },
  onHold: { type: Boolean, default: false },
  holdReason: String,
  placedAt: { type: Date, default: Date.now },
}, { timestamps: true })
export const Order = mongoose.model("Order", OrderSchema)

const AllocationSchema = new Schema({ batchId: Schema.Types.ObjectId, batchNumber: String, expiresAt: Date, warehouseId: Schema.Types.ObjectId, warehouseName: String, quantity: Number, reservationId: Schema.Types.ObjectId }, { _id: false })

const SellerOrderItemSchema = new Schema({
  productId: { type: Schema.Types.ObjectId, ref: "Product", required: true },
  variantId: Schema.Types.ObjectId,
  product: { name: String, slug: String, sku: String, strength: String, prescriptionClass: String, imageUrl: String, categoryId: Schema.Types.ObjectId },
  quantity: { type: Number, required: true }, freeQty: { type: Number, default: 0 },
  fulfilledQty: { type: Number, default: 0 }, receivedQty: { type: Number, default: 0 },
  // Immutable price snapshot (the auditable engine output)
  unitBasePrice: m(true), unitPrice: m(true), discount: m(), tax: m(), total: m(true), lineSubtotal: m(),
  discounts: [{ _id: false, label: String, amount: { type: Number, money: true }, promotionId: Schema.Types.ObjectId }],
  taxRate: Number, priceSource: String, ruleId: Schema.Types.ObjectId, promotionId: Schema.Types.ObjectId,
  allocations: [AllocationSchema],
})

const SellerOrderSchema = new Schema({
  number: { type: String, required: true, unique: true },
  orderId: { type: Schema.Types.ObjectId, ref: "Order", required: true, index: true },
  sellerOrgId: { type: Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
  buyerOrgId: { type: Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
  buyer: { name: String, type: { type: String }, email: String, phone: String, licenseNumber: String },
  seller: { name: String, slug: String },
  branch: { id: Schema.Types.ObjectId, name: String },
  shippingAddress: { line1: String, line2: String, country: String, province: String, district: String, city: String, postalCode: String },
  items: [SellerOrderItemSchema],
  subtotal: m(), discount: m(), tax: m(), shipping: m(), total: m(),
  commissionEstimate: m(),
  currency: { type: String, default: "NPR" },
  status: { type: String, enum: ["pending_approval", "pending", "confirmed", "rejected", "processing", "partially_fulfilled", "packed", "shipped", "delivered", "completed", "cancellation_requested", "cancelled", "returned", "disputed"], default: "pending", index: true },
  paymentStatus: { type: String, enum: ["unpaid", "partially_paid", "paid", "refunded", "credit", "failed"], default: "unpaid" },
  paymentMethod: String,
  creditUsed: { type: Boolean, default: false },
  invoiceId: Schema.Types.ObjectId,
  purchaseOrderId: Schema.Types.ObjectId,
  poNumber: String,
  poReference: String,
  rfqId: Schema.Types.ObjectId,
  contractId: Schema.Types.ObjectId,
  notes: String,
  rejectionReason: String,
  cancellationRequest: { reason: String, status: String, requestedAt: Date, requestedBy: String, previousStatus: String },
  shippingOptionId: String,
  deliveredAt: Date,
  placedAt: { type: Date, default: Date.now, index: true },
}, { timestamps: true })
SellerOrderSchema.index({ sellerOrgId: 1, status: 1, placedAt: -1 })
SellerOrderSchema.index({ buyerOrgId: 1, placedAt: -1 })
SellerOrderSchema.index({ status: 1, deliveredAt: 1 })  // auto-complete job
SellerOrderSchema.index({ placedAt: -1, status: 1 })  // best sellers
SellerOrderSchema.index({ 'items.productId': 1 })
export const SellerOrder = mongoose.model("SellerOrder", SellerOrderSchema)

const OrderEventSchema = new Schema({
  sellerOrderId: { type: Schema.Types.ObjectId, index: true },
  orderId: { type: Schema.Types.ObjectId, index: true },
  status: { type: String, required: true },
  note: String,
  actor: { id: String, name: String, side: { type: String } },
}, { timestamps: { createdAt: true, updatedAt: false } })
OrderEventSchema.index({ sellerOrderId: 1, createdAt: 1 })  // order timeline
export const OrderEvent = mongoose.model("OrderEvent", OrderEventSchema)

/* ------------------------------- Buyer purchase approval rules ------------------------------- */
const ApprovalRuleSchema = new Schema({
  orgId: { type: Schema.Types.ObjectId, required: true, index: true },
  name: { type: String, required: true },
  minAmount: m(true),
  maxAmount: { type: Number, money: true },
  branchIds: [Schema.Types.ObjectId],
  /** controlled/narcotic lines always need approval when true */
  regulatedOnly: { type: Boolean, default: false },
  levels: [{ _id: false, level: Number, approverUserIds: [Schema.Types.ObjectId] }],
  active: { type: Boolean, default: true },
}, { timestamps: true })
export const ApprovalRule = mongoose.model("ApprovalRule", ApprovalRuleSchema)
