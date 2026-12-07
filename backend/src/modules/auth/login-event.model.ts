// Must come first: registers the global serialization plugin (id, money, private fields) before schemas compile.
import "../../lib/mongo.js"
import mongoose, { Schema } from "mongoose"

const LoginEventSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: "User", index: true },
  email: String,
  portal: { type: String, enum: ["seller", "buyer", "admin"] },
  success: Boolean,
  reason: String,
  ip: String,
  userAgent: String,
  location: String,
  mfa: Boolean,
}, { timestamps: { createdAt: true, updatedAt: false } })
LoginEventSchema.index({ createdAt: -1 })
LoginEventSchema.index({ createdAt: 1 }, { expireAfterSeconds: 400 * 86400 })
export const LoginEvent = mongoose.model("LoginEvent", LoginEventSchema)
