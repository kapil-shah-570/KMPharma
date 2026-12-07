// Must come first: registers the global serialization plugin (id, money, private fields) before schemas compile.
import "../../lib/mongo.js"
import mongoose, { Schema } from "mongoose"

const TierSchema = new Schema({ minQty: { type: Number, required: true }, maxQty: Number, unitPrice: { type: Number, required: true, money: true } }, { _id: false })

const PriceRuleSchema = new Schema({
  orgId: { type: Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
  name: { type: String, required: true },
  type: { type: String, enum: ["standard", "quantity_tier", "buyer_category", "contract", "negotiated"], required: true },
  productId: { type: Schema.Types.ObjectId, ref: "Product", required: true, index: true },
  variantId: Schema.Types.ObjectId,
  buyerCategory: { type: String, enum: ["pharmacy", "hospital", "clinic", "distributor", "wholesaler"] },
  customerId: { type: Schema.Types.ObjectId, ref: "Organization" },
  contractId: { type: Schema.Types.ObjectId, ref: "Contract" },
  tiers: { type: [TierSchema], validate: (v: unknown[]) => v.length > 0 },
  minOrderQty: Number,
  maxOrderQty: Number,
  effectiveFrom: { type: Date, required: true },
  effectiveTo: Date,
  priority: { type: Number, default: 10 },
  /** Versioning: revisions close the previous rule instead of mutating it. */
  previousRuleId: { type: Schema.Types.ObjectId },
  deactivatedAt: Date,
}, { timestamps: true })
PriceRuleSchema.index({ productId: 1, effectiveFrom: 1 })
PriceRuleSchema.virtual("status").get(function () {
  const now = new Date()
  if (this.deactivatedAt) return "inactive"
  if (this.effectiveFrom > now) return "scheduled"
  if (this.effectiveTo && this.effectiveTo < now) return "expired"
  return "active"
})
PriceRuleSchema.index({ productId: 1, deactivatedAt: 1, effectiveFrom: 1 })  // active rules for a quote
export const PriceRule = mongoose.model("PriceRule", PriceRuleSchema)

const PriceHistorySchema = new Schema({
  orgId: { type: Schema.Types.ObjectId, required: true, index: true },
  productId: { type: Schema.Types.ObjectId, ref: "Product", required: true, index: true },
  ruleId: Schema.Types.ObjectId,
  previousPrice: { type: Number, money: true },
  newPrice: { type: Number, money: true },
  changedBy: { id: String, name: String },
  reason: String,
  effectiveFrom: Date,
}, { timestamps: { createdAt: true, updatedAt: false } })
export const PriceHistory = mongoose.model("PriceHistory", PriceHistorySchema)

const PromotionSchema = new Schema({
  orgId: { type: Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
  name: { type: String, required: true },
  code: String,
  type: { type: String, enum: ["percentage", "fixed_amount", "quantity_discount", "buy_x_get_y", "bulk_order"], required: true },
  campaign: { type: String, enum: ["general", "festival", "seasonal", "new_product", "customer_specific", "contractual"], default: "general" },
  value: Number,
  minQty: Number,
  buyQty: Number,
  getQty: Number,
  freeProductId: { type: Schema.Types.ObjectId, ref: "Product" },
  minOrderValue: { type: Number, money: true },
  maxDiscount: { type: Number, money: true },
  productIds: [{ type: Schema.Types.ObjectId, ref: "Product" }],
  buyerCategories: [String],
  customerIds: [{ type: Schema.Types.ObjectId }],
  startsAt: { type: Date, required: true },
  endsAt: { type: Date, required: true },
  usageLimit: Number,
  usedCount: { type: Number, default: 0 },
  status: { type: String, enum: ["draft", "pending_approval", "scheduled", "active", "paused", "expired", "rejected"], default: "pending_approval", index: true },
  rejectionReason: String,
  complianceWarnings: [String],
}, { timestamps: true })
PromotionSchema.index({ productIds: 1, status: 1, startsAt: 1, endsAt: 1 })
export const Promotion = mongoose.model("Promotion", PromotionSchema)
