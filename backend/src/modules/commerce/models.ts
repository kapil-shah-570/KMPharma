// Must come first: registers the global serialization plugin (id, money, private fields) before schemas compile.
import "../../lib/mongo.js"
import mongoose, { Schema } from "mongoose"

const m = (required = false) => ({ type: Number, money: true, required, default: required ? undefined : 0 })
const actor = { id: String, name: String }

/* ------------------------------- Returns & disputes ------------------------------- */
const ReturnSchema = new Schema({
  number: { type: String, required: true, unique: true },
  sellerOrderId: { type: Schema.Types.ObjectId, required: true, index: true },
  order: { id: Schema.Types.ObjectId, number: String },
  buyerOrgId: { type: Schema.Types.ObjectId, required: true, index: true },
  sellerOrgId: { type: Schema.Types.ObjectId, required: true, index: true },
  buyer: { id: Schema.Types.ObjectId, name: String },
  supplier: { id: Schema.Types.ObjectId, name: String },
  type: { type: String, enum: ["return", "replacement"], required: true },
  items: [{ _id: false, orderItemId: Schema.Types.ObjectId, productId: Schema.Types.ObjectId, productName: String, quantity: Number, reason: String, batchNumber: String, batchId: Schema.Types.ObjectId, unitRefund: { type: Number, money: true } }],
  attachmentIds: [Schema.Types.ObjectId],
  notes: String,
  status: { type: String, enum: ["requested", "approved", "rejected", "received", "refunded", "replaced"], default: "requested", index: true },
  decisionReason: String,
  /** Inspection outcome per line on receipt; goods always land in quarantine first. */
  inspection: [{ _id: false, orderItemId: Schema.Types.ObjectId, condition: { type: String, enum: ["resellable", "damaged", "expired", "recalled"] }, quantity: Number }],
  refundId: Schema.Types.ObjectId,
  requestedBy: actor,
}, { timestamps: true })
export const ReturnRequest = mongoose.model("ReturnRequest", ReturnSchema)

const DisputeSchema = new Schema({
  number: { type: String, required: true, unique: true },
  sellerOrderId: { type: Schema.Types.ObjectId, required: true, index: true },
  order: { id: Schema.Types.ObjectId, number: String },
  buyerOrgId: { type: Schema.Types.ObjectId, required: true, index: true },
  sellerOrgId: { type: Schema.Types.ObjectId, required: true, index: true },
  buyer: { id: Schema.Types.ObjectId, name: String },
  supplier: { id: Schema.Types.ObjectId, name: String },
  subject: { type: String, required: true }, description: { type: String, required: true },
  attachmentIds: [Schema.Types.ObjectId],
  status: { type: String, enum: ["open", "under_review", "resolved", "escalated", "closed"], default: "open", index: true },
  messages: [{ author: String, authorId: String, side: { type: String, enum: ["buyer", "seller", "admin"] }, message: String, createdAt: { type: Date, default: Date.now } }],
  resolution: String,
  resolutionType: { type: String, enum: ["refund", "replacement", "no_action", "partial_refund"] },
  refundAmount: { type: Number, money: true },
  /** Order status when the dispute was opened; restored on resolution. */
  orderStatusBefore: String,
  assignedTo: actor,
  slaDueAt: Date,
}, { timestamps: true })
export const Dispute = mongoose.model("Dispute", DisputeSchema)

/* ------------------------------- Reviews & favourites ------------------------------- */
const ReviewSchema = new Schema({
  sellerOrderId: { type: Schema.Types.ObjectId, required: true, unique: true },
  buyerOrgId: { type: Schema.Types.ObjectId, required: true, index: true },
  sellerOrgId: { type: Schema.Types.ObjectId, required: true, index: true },
  buyerName: String,
  rating: { type: Number, min: 1, max: 5, required: true },
  ratings: { quality: Number, delivery: Number, communication: Number, packaging: Number },
  comment: { type: String, maxlength: 2000 },
  reply: { text: String, at: Date },
  status: { type: String, enum: ["published", "hidden", "flagged"], default: "published" },
}, { timestamps: true })
ReviewSchema.index({ sellerOrgId: 1, status: 1 })
export const Review = mongoose.model("Review", ReviewSchema)

const FavouriteSchema = new Schema({
  orgId: { type: Schema.Types.ObjectId, required: true, index: true },
  kind: { type: String, enum: ["products", "suppliers"], required: true },
  refId: { type: Schema.Types.ObjectId, required: true },
  preferred: { type: Boolean, default: false },
}, { timestamps: true })
FavouriteSchema.index({ orgId: 1, kind: 1, refId: 1 }, { unique: true })
export const Favourite = mongoose.model("Favourite", FavouriteSchema)

/* ------------------------------- Support & messaging ------------------------------- */
const TicketSchema = new Schema({
  number: { type: String, required: true, unique: true },
  portal: { type: String, enum: ["seller", "buyer"], required: true },
  orgId: { type: Schema.Types.ObjectId, required: true, index: true },
  orgName: String,
  subject: { type: String, required: true },
  category: { type: String, default: "general" },
  priority: { type: String, enum: ["low", "normal", "high", "urgent"], default: "normal" },
  status: { type: String, enum: ["open", "pending", "in_progress", "resolved", "closed"], default: "open", index: true },
  messages: [{ authorId: String, author: String, side: { type: String, enum: ["customer", "admin"] }, message: String, attachmentIds: [Schema.Types.ObjectId], internal: { type: Boolean, default: false }, createdAt: { type: Date, default: Date.now } }],
  assignedTo: actor,
  createdBy: actor,
  reference: { type: { type: String }, id: String },
  slaDueAt: Date,
}, { timestamps: true })
export const SupportTicket = mongoose.model("SupportTicket", TicketSchema)

const ConversationSchema = new Schema({
  sellerOrgId: { type: Schema.Types.ObjectId, required: true, index: true },
  buyerOrgId: { type: Schema.Types.ObjectId, required: true, index: true },
  seller: { name: String }, buyer: { name: String },
  subject: String,
  reference: { type: { type: String, enum: ["order", "rfq", "product", "general"] }, id: String, label: String },
  lastMessage: { text: String, at: Date, side: String },
  unread: { seller: { type: Number, default: 0 }, buyer: { type: Number, default: 0 } },
}, { timestamps: true })
ConversationSchema.index({ sellerOrgId: 1, buyerOrgId: 1, "reference.type": 1, "reference.id": 1 })
export const Conversation = mongoose.model("Conversation", ConversationSchema)

const MessageSchema = new Schema({
  conversationId: { type: Schema.Types.ObjectId, required: true, index: true },
  side: { type: String, enum: ["seller", "buyer"], required: true },
  authorId: String, author: String,
  text: { type: String, maxlength: 5000 },
  attachmentIds: [Schema.Types.ObjectId],
}, { timestamps: { createdAt: true, updatedAt: false } })
MessageSchema.index({ conversationId: 1, createdAt: -1 })  // message history
export const Message = mongoose.model("Message", MessageSchema)

/* ------------------------------- RFQ & quotations ------------------------------- */
const RFQSchema = new Schema({
  number: { type: String, required: true, unique: true },
  buyerOrgId: { type: Schema.Types.ObjectId, required: true, index: true },
  buyer: { name: String, type: { type: String } },
  branchId: Schema.Types.ObjectId,
  title: { type: String, required: true },
  items: [{ productId: Schema.Types.ObjectId, productName: { type: String, required: true }, genericName: String, strength: String, dosageForm: String, quantity: { type: Number, required: true }, unit: String, targetPrice: { type: Number, money: true }, notes: String }],
  supplierIds: [Schema.Types.ObjectId],
  visibility: { type: String, enum: ["invited", "open"], default: "invited" },
  deliveryBy: Date, closesAt: { type: Date, required: true },
  paymentTerms: String, notes: String,
  attachmentIds: [Schema.Types.ObjectId],
  status: { type: String, enum: ["draft", "open", "closed", "awarded", "cancelled", "expired"], default: "draft", index: true },
  awardedQuotationId: Schema.Types.ObjectId,
  cancelReason: String,
  createdBy: actor,
}, { timestamps: true })
RFQSchema.index({ status: 1, visibility: 1, closesAt: 1 })  // supplier RFQ feed & expiry
RFQSchema.index({ supplierIds: 1, status: 1 })
export const RFQ = mongoose.model("RFQ", RFQSchema)

const QuotationSchema = new Schema({
  number: { type: String, required: true, unique: true },
  rfqId: { type: Schema.Types.ObjectId, required: true, index: true },
  sellerOrgId: { type: Schema.Types.ObjectId, required: true, index: true },
  buyerOrgId: { type: Schema.Types.ObjectId, required: true, index: true },
  supplier: { name: String },
  items: [{ _id: false, rfqItemId: Schema.Types.ObjectId, productId: Schema.Types.ObjectId, unitPrice: { type: Number, money: true, required: true }, quantity: Number, taxRate: { type: Number, default: 13 }, leadTimeDays: Number, notes: String }],
  subtotal: m(), tax: m(), total: m(),
  validUntil: { type: Date, required: true },
  terms: String,
  version: { type: Number, default: 1 },
  history: [{ _id: false, version: Number, by: { type: String, enum: ["buyer", "seller"] }, items: Schema.Types.Mixed, message: String, at: Date }],
  status: { type: String, enum: ["submitted", "countered", "revised", "accepted", "rejected", "withdrawn", "expired"], default: "submitted", index: true },
  rejectionReason: String,
  messages: [{ _id: false, side: String, author: String, message: String, at: { type: Date, default: Date.now } }],
}, { timestamps: true })
QuotationSchema.index({ rfqId: 1, sellerOrgId: 1 })
QuotationSchema.index({ status: 1, validUntil: 1 })  // expiry job
export const Quotation = mongoose.model("Quotation", QuotationSchema)

/* ------------------------------- Contracts ------------------------------- */
const ContractSchema = new Schema({
  number: { type: String, required: true, unique: true },
  sellerOrgId: { type: Schema.Types.ObjectId, required: true, index: true },
  buyerOrgId: { type: Schema.Types.ObjectId, required: true, index: true },
  buyer: { name: String },
  title: { type: String, required: true },
  startsAt: { type: Date, required: true }, endsAt: { type: Date, required: true },
  items: [{ _id: false, productId: Schema.Types.ObjectId, productName: String, unitPrice: { type: Number, money: true }, committedQty: Number, deliveredQty: { type: Number, default: 0 } }],
  paymentTerms: String, deliveryTerms: String,
  documentIds: [Schema.Types.ObjectId],
  status: { type: String, enum: ["draft", "active", "expired", "terminated"], default: "draft", index: true },
  priceRuleIds: [Schema.Types.ObjectId],
  createdBy: actor,
}, { timestamps: true })
export const Contract = mongoose.model("Contract", ContractSchema)

/* ------------------------------- Buyer receiving & stock ------------------------------- */
const GRNSchema = new Schema({
  number: { type: String, required: true, unique: true },
  buyerOrgId: { type: Schema.Types.ObjectId, required: true, index: true },
  branchId: { type: Schema.Types.ObjectId, required: true },
  sellerOrderId: { type: Schema.Types.ObjectId, required: true, index: true },
  purchaseOrderId: Schema.Types.ObjectId,
  shipmentId: Schema.Types.ObjectId,
  items: [{ _id: false, orderItemId: Schema.Types.ObjectId, productId: Schema.Types.ObjectId, productName: String, batchNumber: String, expiresAt: Date, receivedQty: Number, acceptedQty: Number, rejectedQty: Number, rejectionReason: String }],
  notes: String,
  receivedBy: actor,
  receivedAt: { type: Date, default: Date.now },
  invoiceMatch: { status: { type: String, enum: ["pending", "matched", "mismatch"] }, discrepancies: [{ _id: false, productName: String, field: String, expected: Number, actual: Number }] },
}, { timestamps: true })
export const GoodsReceipt = mongoose.model("GoodsReceipt", GRNSchema)

const BuyerStockSchema = new Schema({
  orgId: { type: Schema.Types.ObjectId, required: true, index: true },
  branchId: { type: Schema.Types.ObjectId, required: true, index: true },
  productId: Schema.Types.ObjectId,
  productName: { type: String, required: true },
  batchNumber: { type: String, required: true },
  expiresAt: Date,
  quantity: { type: Number, default: 0, min: 0 },
  reorderLevel: { type: Number, default: 0 },
  unitCost: { type: Number, money: true },
  supplierId: Schema.Types.ObjectId,
  status: { type: String, enum: ["active", "recalled", "expired", "quarantined"], default: "active" },
}, { timestamps: true })
BuyerStockSchema.index({ orgId: 1, branchId: 1, productId: 1, batchNumber: 1 }, { unique: true })
BuyerStockSchema.index({ productId: 1, batchNumber: 1 })  // recall flagging
export const BuyerStockItem = mongoose.model("BuyerStockItem", BuyerStockSchema)

const BuyerMovementSchema = new Schema({
  orgId: { type: Schema.Types.ObjectId, required: true, index: true },
  itemId: { type: Schema.Types.ObjectId, required: true, index: true },
  branchId: Schema.Types.ObjectId,
  productName: String, batchNumber: String,
  type: { type: String, required: true },
  quantity: Number, balanceAfter: Number, reason: String, reference: String,
  performedBy: actor,
}, { timestamps: { createdAt: true, updatedAt: false } })
export const BuyerStockMovement = mongoose.model("BuyerStockMovement", BuyerMovementSchema)

/* ------------------------------- Recalls ------------------------------- */
const RecallSchema = new Schema({
  number: { type: String, required: true, unique: true },
  initiatedBy: { type: String, enum: ["seller", "admin", "regulator"], required: true },
  sellerOrgId: { type: Schema.Types.ObjectId, required: true, index: true },
  productId: { type: Schema.Types.ObjectId, required: true },
  productName: String,
  batchIds: [Schema.Types.ObjectId], batchNumbers: [String],
  reason: { type: String, required: true },
  severity: { type: String, enum: ["class_i", "class_ii", "class_iii"], required: true },
  instructions: String,
  status: { type: String, enum: ["open", "notifying", "in_progress", "closed"], default: "open", index: true },
  affectedBuyers: [{ _id: false, buyerOrgId: Schema.Types.ObjectId, name: String, quantity: Number, notifiedAt: Date, acknowledgedAt: Date, returnedQty: { type: Number, default: 0 } }],
  regulatoryReports: [{ _id: false, authority: String, reference: String, submittedAt: Date, fileId: Schema.Types.ObjectId }],
  closedAt: Date, closureNotes: String,
  createdBy: actor,
}, { timestamps: true })
export const Recall = mongoose.model("Recall", RecallSchema)

/* ------------------------------- Platform marketing & plans ------------------------------- */
const PlanSchema = new Schema({ name: { type: String, required: true }, code: { type: String, required: true, unique: true }, price: m(true), interval: { type: String, enum: ["monthly", "yearly"], default: "monthly" }, features: [String], limits: { products: Number, users: Number, warehouses: Number }, commissionDiscountPct: Number, status: { type: String, enum: ["active", "inactive"], default: "active" } }, { timestamps: true })
export const Plan = mongoose.model("Plan", PlanSchema)

const SubscriptionSchema = new Schema({ orgId: { type: Schema.Types.ObjectId, required: true, index: true }, orgName: String, planId: { type: Schema.Types.ObjectId, required: true }, planName: String, status: { type: String, enum: ["trialing", "active", "past_due", "cancelled", "expired"], default: "active" }, currentPeriodStart: Date, currentPeriodEnd: Date, cancelAtPeriodEnd: { type: Boolean, default: false } }, { timestamps: true })
export const Subscription = mongoose.model("Subscription", SubscriptionSchema)

const PlacementSchema = new Schema({
  kind: { type: String, enum: ["banner", "placement", "coupon", "seller_promotion"], required: true, index: true },
  name: { type: String, required: true },
  slot: String, imageFileId: Schema.Types.ObjectId, link: String,
  /** Home-page slider banners: marketing copy, who sees it, and performance. */
  subtitle: String, ctaLabel: String,
  audience: { type: String, enum: ["all", "guests", "buyers", "sellers"], default: "all" }, buyerTypes: [String],
  impressions: { type: Number, default: 0 }, clicks: { type: Number, default: 0 },
  sellerOrgId: Schema.Types.ObjectId, productIds: [Schema.Types.ObjectId],
  code: { type: String, sparse: true, uppercase: true },
  discountType: { type: String, enum: ["percentage", "fixed"] }, value: Number, maxDiscount: { type: Number, money: true }, minOrderValue: { type: Number, money: true },
  usageLimit: Number, usedCount: { type: Number, default: 0 },
  startsAt: Date, endsAt: Date, priority: { type: Number, default: 0 },
  status: { type: String, enum: ["draft", "pending_approval", "active", "paused", "rejected", "ended"], default: "draft", index: true },
  reviewNote: String,
}, { timestamps: true })
export const Placement = mongoose.model("Placement", PlacementSchema)

const AnnouncementSchema = new Schema({ title: { type: String, required: true }, body: { type: String, required: true }, audience: { type: String, enum: ["all", "sellers", "buyers"], default: "all" }, channels: [String], status: { type: String, enum: ["draft", "scheduled", "sent"], default: "draft" }, scheduledAt: Date, sentAt: Date, createdBy: actor }, { timestamps: true })
export const Announcement = mongoose.model("Announcement", AnnouncementSchema)

const NoticeSchema = new Schema({ orgId: { type: Schema.Types.ObjectId, required: true, index: true }, orgName: String, orgKind: String, type: { type: String, enum: ["warning", "documents_request", "suspension_notice", "information"], default: "information" }, subject: { type: String, required: true }, body: { type: String, required: true }, dueAt: Date, status: { type: String, enum: ["sent", "acknowledged", "resolved"], default: "sent" }, createdBy: actor }, { timestamps: true })
export const ComplianceNotice = mongoose.model("ComplianceNotice", NoticeSchema)
