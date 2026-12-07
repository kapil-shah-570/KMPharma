// Must come first: registers the global serialization plugin (id, money, private fields) before schemas compile.
import "../../lib/mongo.js"
import mongoose, { Schema } from "mongoose"

const m = (required = false) => ({ type: Number, money: true, required, default: required ? undefined : 0 })

/* ------------------------------- Payments ------------------------------- */
const PaymentSchema = new Schema({
  reference: { type: String, required: true, unique: true },
  /** Unguessable token for the browser hand-off to the gateway (references are sequential). */
  startToken: { type: String, private: true, index: true, sparse: true },
  gateway: { type: String, enum: ["esewa", "khalti", "connectips", "bank_transfer", "cheque", "cash", "credit", "manual"], required: true },
  gatewayRef: { type: String, sparse: true, unique: true },
  type: { type: String, enum: ["order_payment", "invoice_payment", "subscription", "refund", "payout"], required: true },
  buyerOrgId: { type: Schema.Types.ObjectId, index: true },
  sellerOrgId: { type: Schema.Types.ObjectId, index: true },
  orderId: Schema.Types.ObjectId,
  sellerOrderIds: [Schema.Types.ObjectId],
  invoiceId: Schema.Types.ObjectId,
  checkoutId: Schema.Types.ObjectId,
  amount: m(true),
  fee: m(),
  status: { type: String, enum: ["pending", "success", "failed", "refunded", "disputed", "awaiting_verification"], default: "pending", index: true },
  failureReason: String,
  proofFileId: Schema.Types.ObjectId,
  method: String,
  reconciled: { type: Boolean, default: false },
  verifiedAt: Date,
  /** Set once the unpaid-order sweeper has processed this payment (so it is never re-scanned). */
  sweptAt: Date,
  raw: { type: Schema.Types.Mixed, private: true },
  createdBy: { id: String, name: String },
}, { timestamps: true })
PaymentSchema.index({ sellerOrderIds: 1, status: 1 })  // payment for a sub-order
PaymentSchema.index({ orderId: 1 })
PaymentSchema.index({ invoiceId: 1 })
PaymentSchema.index({ status: 1, gateway: 1, createdAt: 1 })  // reverify + unpaid sweeps
PaymentSchema.index({ buyerOrgId: 1, createdAt: -1 })  // buyer payments list
export const Payment = mongoose.model("Payment", PaymentSchema)

/** Processed webhook/callback events (dedupe). */
const GatewayEventSchema = new Schema({ gateway: String, eventId: { type: String, required: true }, receivedAt: { type: Date, default: Date.now } })
GatewayEventSchema.index({ gateway: 1, eventId: 1 }, { unique: true })
export const GatewayEvent = mongoose.model("GatewayEvent", GatewayEventSchema)

const RefundSchema = new Schema({
  reference: { type: String, required: true, unique: true },
  sellerOrderId: { type: Schema.Types.ObjectId, required: true, index: true },
  orderId: Schema.Types.ObjectId,
  buyerOrgId: { type: Schema.Types.ObjectId, index: true },
  sellerOrgId: { type: Schema.Types.ObjectId, index: true },
  paymentId: Schema.Types.ObjectId,
  amount: m(true),
  reason: String,
  source: { type: String, enum: ["cancellation", "return", "dispute", "admin"], default: "cancellation" },
  status: { type: String, enum: ["requested", "approved", "processing", "completed", "rejected", "failed"], default: "requested", index: true },
  approvedBy: { id: String, name: String },
  gatewayRef: String,
}, { timestamps: true })
RefundSchema.index({ paymentId: 1, status: 1 })
export const Refund = mongoose.model("Refund", RefundSchema)

/* ------------------------------- Invoices & credit notes ------------------------------- */
const InvoiceSchema = new Schema({
  number: { type: String, required: true, unique: true },
  sellerOrgId: { type: Schema.Types.ObjectId, required: true, index: true },
  buyerOrgId: { type: Schema.Types.ObjectId, required: true, index: true },
  sellerOrderId: { type: Schema.Types.ObjectId, required: true, unique: true },
  orderNumber: String,
  lines: [{ _id: false, description: String, batchNumbers: [String], quantity: Number, freeQty: Number, unitPrice: { type: Number, money: true }, discount: { type: Number, money: true }, taxRate: Number, tax: { type: Number, money: true }, total: { type: Number, money: true } }],
  subtotal: m(), discount: m(), tax: m(), shipping: m(), total: m(true),
  paid: m(), credited: m(),
  issuedAt: { type: Date, default: Date.now },
  /** When the bill (PDF email + SMS) was delivered to the buyer. */
  emailedAt: Date,
  dueAt: { type: Date, required: true },
  status: { type: String, enum: ["draft", "issued", "partially_paid", "paid", "overdue", "void"], default: "issued", index: true },
}, { timestamps: true })
InvoiceSchema.virtual("balance").get(function () { return Math.max(0, this.total - this.paid - this.credited) })
// toJSON (with virtuals such as `balance`) is configured by the global serialization plugin.
InvoiceSchema.index({ status: 1, dueAt: 1 })  // overdue job
InvoiceSchema.index({ buyerOrgId: 1, issuedAt: -1 })
InvoiceSchema.index({ sellerOrgId: 1, issuedAt: -1 })
export const Invoice = mongoose.model("Invoice", InvoiceSchema)

const CreditNoteSchema = new Schema({
  number: { type: String, required: true, unique: true },
  invoiceId: { type: Schema.Types.ObjectId, required: true, index: true },
  sellerOrgId: { type: Schema.Types.ObjectId, required: true, index: true },
  buyerOrgId: { type: Schema.Types.ObjectId, required: true, index: true },
  amount: m(true),
  reason: { type: String, required: true },
  status: { type: String, enum: ["issued", "applied", "void"], default: "issued" },
  issuedAt: { type: Date, default: Date.now },
}, { timestamps: true })
export const CreditNote = mongoose.model("CreditNote", CreditNoteSchema)

/* ------------------------------- Seller-approved trade credit (no lending/custody) ------------------------------- */
const CreditAccountSchema = new Schema({
  sellerOrgId: { type: Schema.Types.ObjectId, required: true, index: true },
  buyerOrgId: { type: Schema.Types.ObjectId, required: true, index: true },
  limit: m(), used: m(), creditDays: { type: Number, default: 30 },
  status: { type: String, enum: ["requested", "approved", "suspended", "rejected"], default: "requested" },
  requestedLimit: m(), requestedDays: Number, notes: String,
}, { timestamps: true })
CreditAccountSchema.index({ sellerOrgId: 1, buyerOrgId: 1 }, { unique: true })
CreditAccountSchema.virtual("available").get(function () { return Math.max(0, this.limit - this.used) })
export const CreditAccount = mongoose.model("CreditAccount", CreditAccountSchema)

/* ------------------------------- Immutable ledger ------------------------------- */
/**
 * Double-entry-lite: every movement of seller payable is one immutable entry with a signed amount.
 * Balances are derived by aggregation. Corrections are new entries of type "adjustment".
 */
const LedgerSchema = new Schema({
  sellerOrgId: { type: Schema.Types.ObjectId, required: true, index: true },
  type: { type: String, enum: ["sale", "commission", "transaction_fee", "refund", "payout", "adjustment", "subscription_fee", "tds"], required: true },
  amount: { type: Number, required: true, money: true },
  sellerOrderId: Schema.Types.ObjectId,
  settlementId: { type: Schema.Types.ObjectId, index: true },
  refId: String,
  memo: String,
  availableAt: { type: Date, required: true, index: true },
  commissionRule: { id: String, name: String, version: Number, rate: String },
}, { timestamps: { createdAt: true, updatedAt: false } })
for (const op of ["updateOne", "updateMany", "findOneAndUpdate", "deleteOne", "deleteMany", "replaceOne"] as const) {
  LedgerSchema.pre(op, function () {
    // only settlement linkage may be set once
    const u = this.getUpdate() as Record<string, unknown> | null
    const keys = Object.keys((u?.$set as object) ?? {})
    if (op === "updateMany" && keys.length === 1 && keys[0] === "settlementId") return
    throw new Error("Ledger entries are immutable")
  })
}
LedgerSchema.index({ sellerOrgId: 1, settlementId: 1, availableAt: 1 })  // balances & settlement generation
LedgerSchema.index({ sellerOrderId: 1, type: 1 })  // idempotent delivery posting
export const LedgerEntry = mongoose.model("LedgerEntry", LedgerSchema)

/* ------------------------------- Commission rules (versioned) ------------------------------- */
const CommissionRuleSchema = new Schema({
  ruleKey: { type: String, required: true, index: true },
  name: { type: String, required: true },
  scope: { type: String, enum: ["global", "category", "seller", "plan"], required: true },
  scopeRefId: Schema.Types.ObjectId,
  scopeRefName: String,
  type: { type: String, enum: ["percentage", "fixed"], required: true },
  value: { type: Number, required: true },
  minFee: { type: Number, money: true },
  maxFee: { type: Number, money: true },
  transactionFee: { percentage: Number, fixed: { type: Number, money: true } },
  priority: { type: Number, default: 10 },
  version: { type: Number, default: 1 },
  effectiveFrom: { type: Date, required: true },
  effectiveTo: Date,
  supersededAt: Date,
  inactive: { type: Boolean, default: false },
  reason: String,
  createdBy: { id: String, name: String },
}, { timestamps: true })
CommissionRuleSchema.virtual("status").get(function () {
  const now = new Date()
  if (this.inactive) return "inactive"
  if (this.supersededAt && this.supersededAt <= now) return "superseded"
  if (this.effectiveFrom > now) return "scheduled"
  if (this.effectiveTo && this.effectiveTo < now) return "superseded"
  return "active"
})
CommissionRuleSchema.index({ inactive: 1, effectiveFrom: 1 })
export const CommissionRule = mongoose.model("CommissionRule", CommissionRuleSchema)

/* ------------------------------- Settlements & adjustments ------------------------------- */
const SettlementSchema = new Schema({
  number: { type: String, required: true, unique: true },
  sellerOrgId: { type: Schema.Types.ObjectId, required: true, index: true },
  periodStart: Date, periodEnd: Date,
  gross: m(), commission: m(), fees: m(), refunds: m(), adjustments: m(), tax: m(), netPayout: m(),
  status: { type: String, enum: ["draft", "pending_approval", "approved", "processing", "paid", "on_hold", "failed"], default: "draft", index: true },
  preparedBy: { id: String, name: String },
  approvals: [{ _id: false, approver: { id: String, name: String }, decision: String, comment: String, at: Date }],
  bankTransfer: { bank: String, reference: String, amount: { type: Number, money: true }, transferredAt: Date, proofFileId: Schema.Types.ObjectId, recordedBy: { id: String, name: String } },
  holdReason: String,
}, { timestamps: true })
SettlementSchema.index({ sellerOrgId: 1, status: 1, createdAt: -1 })
export const Settlement = mongoose.model("Settlement", SettlementSchema)

const AdjustmentSchema = new Schema({
  number: { type: String, required: true, unique: true },
  target: { type: { type: String, enum: ["settlement", "payment", "invoice", "seller_balance"] }, id: String, label: String },
  sellerOrgId: Schema.Types.ObjectId,
  amount: m(true),
  direction: { type: String, enum: ["credit", "debit"], required: true },
  reason: { type: String, required: true },
  status: { type: String, enum: ["pending_approval", "approved", "rejected", "posted"], default: "pending_approval" },
  createdBy: { id: String, name: String },
  approvedBy: { id: String, name: String },
  decisionComment: String,
}, { timestamps: true })
export const Adjustment = mongoose.model("Adjustment", AdjustmentSchema)
