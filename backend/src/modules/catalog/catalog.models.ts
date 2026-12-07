// Must come first: registers the global serialization plugin (id, money, private fields) before schemas compile.
import "../../lib/mongo.js"
import mongoose, { Schema } from "mongoose"

const CategorySchema = new Schema({
  name: { type: String, required: true, trim: true },
  slug: { type: String, required: true, unique: true },
  parentId: { type: Schema.Types.ObjectId, ref: "Category" },
  kind: { type: String, enum: ["medicine", "medical_equipment", "healthcare_supply"], default: "medicine" },
  position: { type: Number, default: 0 },
  active: { type: Boolean, default: true },
}, { timestamps: true })
export const Category = mongoose.model("Category", CategorySchema)

/** Master data (generics, brands, dosage forms, strength units, attributes) in one collection keyed by `kind`. */
const MasterSchema = new Schema({
  kind: { type: String, enum: ["generics", "brands", "dosage-forms", "strength-units", "attributes"], required: true, index: true },
  name: { type: String, required: true, trim: true },
  code: String,
  description: String,
  active: { type: Boolean, default: true },
  extra: { type: Schema.Types.Mixed, default: {} },
}, { timestamps: true })
MasterSchema.index({ kind: 1, name: 1 }, { unique: true })
export const MasterItem = mongoose.model("MasterItem", MasterSchema)

const VariantSchema = new Schema({
  name: { type: String, required: true },
  sku: { type: String, required: true },
  gtin: String,
  packageSize: { type: String, required: true },
  strength: String,
  mrp: { type: Number, money: true },
  wholesalePrice: { type: Number, required: true, money: true },
  minOrderQty: { type: Number, default: 1 },
  maxOrderQty: Number,
  status: { type: String, enum: ["active", "inactive", "suspended"], default: "active" },
})

const ProductSchema = new Schema({
  orgId: { type: Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
  name: { type: String, required: true, trim: true, maxlength: 200 },
  slug: { type: String, unique: true },
  brandName: { type: String, required: true },
  genericName: { type: String, required: true, index: true },
  genericId: { type: Schema.Types.ObjectId, ref: "MasterItem" },
  brandId: { type: Schema.Types.ObjectId, ref: "MasterItem" },
  manufacturer: { type: String, required: true },
  description: { type: String, maxlength: 5000 },
  categoryId: { type: Schema.Types.ObjectId, ref: "Category", required: true, index: true },
  activeIngredients: [{ _id: false, name: String, strength: String }],
  strength: { type: String, required: true },
  dosageForm: { type: String, required: true },
  packageSize: { type: String, required: true },
  unit: { type: String, required: true },
  sku: { type: String, required: true },
  gtin: String,
  imageIds: [{ type: Schema.Types.ObjectId, ref: "File" }],
  imageReviews: { type: Schema.Types.Mixed, default: {} },
  documentIds: [{ type: Schema.Types.ObjectId, ref: "File" }],
  registrationNumber: String,
  registration: {
    status: { type: String, enum: ["unverified", "verified", "invalid", "expired"], default: "unverified" },
    expiresAt: Date, method: String, reference: String, verifiedBy: { id: String, name: String }, verifiedAt: Date,
  },
  regulatoryClass: String,
  storage: { condition: { type: String, enum: ["room_temperature", "cool", "refrigerated", "frozen"], default: "room_temperature" }, minTempC: Number, maxTempC: Number, notes: String },
  prescriptionClass: { type: String, enum: ["otc", "prescription", "controlled", "narcotic"], required: true, index: true },
  mrp: { type: Number, money: true },
  wholesalePrice: { type: Number, required: true, money: true },
  tax: { taxable: { type: Boolean, default: true }, rate: { type: Number, default: 13 }, hsCode: String, inclusive: { type: Boolean, default: false } },
  minOrderQty: { type: Number, default: 1 },
  maxOrderQty: Number,
  lowStockThreshold: { type: Number, default: 0 },
  availability: { type: String, enum: ["in_stock", "out_of_stock", "made_to_order", "discontinued"], default: "in_stock" },
  status: { type: String, enum: ["draft", "pending_approval", "active", "inactive", "rejected", "suspended", "discontinued", "archived"], default: "draft", index: true },
  statusReason: String,
  restricted: { type: Boolean, default: false, index: true },
  restriction: { reason: String, allowedBuyerTypes: [String] },
  variants: [VariantSchema],
  /** Normalized key for equivalence: generic|strength|form */
  equivalenceKey: { type: String, index: true },
  deliveryOptions: { type: [String], default: ["standard"] },
  returnPolicy: String,
  submittedAt: Date,
  version: { type: Number, default: 1 },
}, { timestamps: true })
ProductSchema.index({ orgId: 1, sku: 1 }, { unique: true })
ProductSchema.index({ name: "text", genericName: "text", brandName: "text", manufacturer: "text" }, { weights: { name: 5, genericName: 4, brandName: 3, manufacturer: 1 } })
ProductSchema.index({ status: 1, prescriptionClass: 1, categoryId: 1 })
ProductSchema.pre("save", function () {
  const norm = (s: string) => s.toLowerCase().replace(/\s+/g, "").replace(/mg|milligram/g, "mg")
  this.equivalenceKey = `${norm(this.genericName)}|${norm(this.strength)}|${norm(this.dosageForm)}`
})
ProductSchema.index({ orgId: 1, status: 1, createdAt: -1 })  // seller catalogue list, marketplace by supplier
ProductSchema.index({ status: 1, createdAt: -1 })  // marketplace newest
ProductSchema.index({ equivalenceKey: 1, status: 1 })  // equivalents
export const Product = mongoose.model("Product", ProductSchema)

/** Versioned product change history (field-level diffs). */
const ProductChangeSchema = new Schema({
  productId: { type: Schema.Types.ObjectId, required: true, index: true },
  version: Number,
  actor: { id: String, name: String, type: { type: String } },
  changes: [{ _id: false, field: String, from: Schema.Types.Mixed, to: Schema.Types.Mixed }],
  note: String,
}, { timestamps: { createdAt: true, updatedAt: false } })
ProductChangeSchema.index({ productId: 1, createdAt: -1 })  // product history
export const ProductChange = mongoose.model("ProductChange", ProductChangeSchema)
