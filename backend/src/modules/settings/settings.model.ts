// Must come first: registers the global serialization plugin (id, money, private fields) before schemas compile.
import "../../lib/mongo.js"
import mongoose, { Schema } from "mongoose"
import { redis } from "../../lib/redis.js"
import { bumpCatalogVersion } from "../../middleware/response-cache.js"

const SettingsSchema = new Schema({
  _id: { type: String, default: "platform" },
  marketplace: { name: { type: String, default: "KM Pharma" }, country: { type: String, default: "Nepal" }, currency: { type: String, default: "NPR" }, timezone: { type: String, default: "Asia/Kathmandu" }, supportEmail: String, supportPhone: String },
  tax: { vatRate: { type: Number, default: 13 }, vatInclusiveDisplay: { type: Boolean, default: false }, tdsOnPayoutPct: { type: Number, default: 1.5 }, taxRegistrationNumber: String },
  policies: { product: String, seller: String, buyer: String, returnWindowDays: { type: Number, default: 7 }, minShelfLifeMonths: { type: Number, default: 6 }, maxDiscountPct: { type: Number, default: 100 }, publicPricing: { type: Boolean, default: true } },
  commission: { defaultRuleId: String, settlementCycle: { type: String, default: "weekly" }, payoutHoldDays: { type: Number, default: 7 }, minPayout: { type: Number, default: 100000, money: true } },
  notifications: { emailFrom: String, smsSenderId: String, adminAlertEmails: [String] },
  security: { sessionTimeoutMinutes: { type: Number, default: 720 }, idleTimeoutMinutes: { type: Number, default: 15 }, passwordMinLength: { type: Number, default: 10 }, mfaRequiredForAdmins: { type: Boolean, default: true }, mfaRequiredForSellers: { type: Boolean, default: false }, mfaRequiredForBuyers: { type: Boolean, default: false }, ipAllowlist: [String], maxLoginAttempts: { type: Number, default: 5 } },
  api: { rateLimitPerMinute: { type: Number, default: 600 }, webhookRetries: { type: Number, default: 5 }, gateways: [{ _id: false, id: String, name: String, enabled: Boolean, mode: String, merchantIdMasked: String, credentialsEnc: { type: String, private: true } }] },
  maintenance: { enabled: { type: Boolean, default: false }, message: String, allowAdmins: { type: Boolean, default: true }, scheduledEnd: Date },
  updatedBy: { id: String, name: String },
}, { timestamps: true })
export const PlatformSettings = mongoose.model("PlatformSettings", SettingsSchema)

/** Cached settings (30s). */
export async function getSettings() {
  const c = await redis.get("settings:platform")
  if (c) return PlatformSettings.hydrate(JSON.parse(c))
  const s = (await PlatformSettings.findById("platform")) ?? (await PlatformSettings.create({ _id: "platform" }))
  await redis.set("settings:platform", JSON.stringify(s.toObject({ getters: false, virtuals: false })), "EX", 30)
  return s
}
// Settings (public pricing, shelf life, discount caps) shape public catalogue pages: drop those caches too.
export const invalidateSettings = async () => { await redis.del("settings:platform"); await bumpCatalogVersion() }
