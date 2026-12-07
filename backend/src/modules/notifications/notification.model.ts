// Must come first: registers the global serialization plugin (id, money, private fields) before schemas compile.
import "../../lib/mongo.js"
import mongoose, { Schema } from "mongoose"

const NotificationSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
  type: { type: String, required: true },
  title: { type: String, required: true },
  body: { type: String, required: true },
  link: String,
  read: { type: Boolean, default: false },
}, { timestamps: true })
NotificationSchema.index({ userId: 1, read: 1, createdAt: -1 })
NotificationSchema.index({ createdAt: 1 }, { expireAfterSeconds: 180 * 86400 })
export const Notification = mongoose.model("Notification", NotificationSchema)

const TemplateSchema = new Schema({
  key: { type: String, required: true },
  channel: { type: String, enum: ["email", "sms", "in_app"], required: true },
  name: { type: String, required: true },
  subject: String,
  body: { type: String, required: true },
  variables: [String],
  active: { type: Boolean, default: true },
  version: { type: Number, default: 1 },
}, { timestamps: true })
TemplateSchema.index({ key: 1, channel: 1 }, { unique: true })
export const NotificationTemplate = mongoose.model("NotificationTemplate", TemplateSchema)
