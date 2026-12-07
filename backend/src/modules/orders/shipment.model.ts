// Must come first: registers the global serialization plugin (id, money, private fields) before schemas compile.
import "../../lib/mongo.js"
import mongoose, { Schema } from "mongoose"

const DeliveryPartnerSchema = new Schema({
  orgId: { type: Schema.Types.ObjectId, index: true }, // null = platform-managed partner
  name: { type: String, required: true }, contactName: String, phone: { type: String, required: true }, email: String,
  coldChainCapable: { type: Boolean, default: false }, trackingUrlTemplate: String, regions: [String],
  status: { type: String, enum: ["active", "inactive", "suspended"], default: "active" },
  performance: { onTimeRate: Number, avgDeliveryDays: Number, excursions: Number },
}, { timestamps: true })
export const DeliveryPartner = mongoose.model("DeliveryPartner", DeliveryPartnerSchema)

const ShipmentSchema = new Schema({
  number: { type: String, required: true, unique: true },
  sellerOrgId: { type: Schema.Types.ObjectId, required: true, index: true },
  buyerOrgId: { type: Schema.Types.ObjectId, required: true, index: true },
  sellerOrderId: { type: Schema.Types.ObjectId, required: true, index: true },
  order: { id: Schema.Types.ObjectId, number: String },
  buyer: { id: Schema.Types.ObjectId, name: String },
  warehouse: { id: Schema.Types.ObjectId, name: String },
  deliveryPartner: { id: Schema.Types.ObjectId, name: String },
  trackingNumber: String,
  items: [{ _id: false, orderItemId: Schema.Types.ObjectId, productId: Schema.Types.ObjectId, productName: String, batchId: Schema.Types.ObjectId, batchNumber: String, expiresAt: Date, quantity: Number }],
  coldChain: { type: Boolean, default: false },
  tempRange: { minC: Number, maxC: Number },
  status: { type: String, enum: ["created", "picked", "in_transit", "out_for_delivery", "delivered", "failed", "returned"], default: "created", index: true },
  temperatureLogs: [{ _id: false, recordedAt: Date, tempC: Number, withinRange: Boolean, recordedBy: String }],
  excursion: { type: Boolean, default: false, index: true },
  proofOfDelivery: { receivedBy: String, fileIds: [Schema.Types.ObjectId], deliveredAt: Date },
  documentIds: [Schema.Types.ObjectId],
  events: [{ _id: false, status: String, location: String, note: String, createdAt: { type: Date, default: Date.now } }],
  notes: String,
  deliveredAt: Date,
  receiptConfirmedAt: Date,
  /** Live tracking: latest position shared by the seller/driver, the recent route (capped) and the ETA. */
  currentLocation: { lat: Number, lng: Number, label: String, at: Date },
  route: [{ _id: false, lat: Number, lng: Number, label: String, at: Date }],
  eta: Date,
}, { timestamps: true })
ShipmentSchema.index({ sellerOrgId: 1, createdAt: -1 })
ShipmentSchema.index({ 'items.batchId': 1 })  // recall traceability
export const Shipment = mongoose.model("Shipment", ShipmentSchema)
