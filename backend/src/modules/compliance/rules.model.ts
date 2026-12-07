// Must come first: registers the global serialization plugin (id, money, private fields) before schemas compile.
import "../../lib/mongo.js"
import mongoose, { Schema } from "mongoose"
import { redis } from "../../lib/redis.js"
import { bumpCatalogVersion } from "../../middleware/response-cache.js"

/**
 * Versioned regulatory rules. Each save creates a new document (version+1); the active version for a key is
 * the highest version whose effectiveFrom ≤ now and active=true.
 */
const RuleSchema = new Schema({
  key: { type: String, required: true },
  name: { type: String, required: true },
  type: { type: String, enum: ["eligibility_matrix", "quantity_limit", "required_license", "document_expiry", "suspicious_pattern"], required: true },
  config: { type: Schema.Types.Mixed, required: true },
  version: { type: Number, required: true },
  active: { type: Boolean, default: true },
  effectiveFrom: { type: Date, default: Date.now },
  reason: String,
  updatedBy: { id: String, name: String },
}, { timestamps: true })
RuleSchema.index({ key: 1, version: -1 }, { unique: true })
export const RegulatoryRule = mongoose.model("RegulatoryRule", RuleSchema)

type Cls = "otc" | "prescription" | "controlled" | "narcotic"
export interface RulesSnapshot {
  matrix: Record<string, Partial<Record<Cls, boolean>>>
  limits: { prescriptionClass: Cls; buyerType: string; period: "order" | "month"; maxUnits: number }[]
  requiredLicenses: Record<string, string[]>
  expiry: { warnDays: number[]; graceDays: number; autoSuspend: boolean }
  suspicious: Record<string, number>
}

/** Sensible defaults if rules are not yet configured (conservative). */
export const DEFAULT_RULES: RulesSnapshot = {
  matrix: {
    retail_pharmacy: { otc: true, prescription: true, controlled: true }, medical_store: { otc: true, prescription: true },
    hospital: { otc: true, prescription: true, controlled: true, narcotic: true }, nursing_home: { otc: true, prescription: true, controlled: true },
    clinic: { otc: true, prescription: true }, diagnostic_center: { otc: true }, healthcare_institution: { otc: true, prescription: true },
    wholesaler: { otc: true, prescription: true, controlled: true }, distributor: { otc: true, prescription: true, controlled: true, narcotic: true },
  },
  limits: [],
  requiredLicenses: {
    retail_pharmacy: ["pharmacy_license"], medical_store: ["pharmacy_license"], hospital: ["institutional_license"], nursing_home: ["institutional_license"],
    clinic: ["institutional_license"], diagnostic_center: ["institutional_license"], healthcare_institution: ["institutional_license"],
    wholesaler: ["wholesale_license"], distributor: ["wholesale_license"],
  },
  expiry: { warnDays: [60, 30, 7], graceDays: 0, autoSuspend: true },
  suspicious: { controlledVolumeMultiplier: 3, newBuyerHighValueThreshold: 500000, splitOrderWindowHours: 24, splitOrderCount: 4 },
}

export async function activeRules(): Promise<RulesSnapshot> {
  const cached = await redis.get("rules:active")
  if (cached) return JSON.parse(cached) as RulesSnapshot
  const now = new Date()
  const latest = await RegulatoryRule.aggregate([
    { $match: { effectiveFrom: { $lte: now } } },
    { $sort: { key: 1, version: -1 } },
    { $group: { _id: "$key", doc: { $first: "$$ROOT" } } },
  ])
  const snap: RulesSnapshot = structuredClone(DEFAULT_RULES)
  for (const { doc } of latest) {
    if (!doc.active) continue
    if (doc.type === "eligibility_matrix") snap.matrix = doc.config.matrix
    if (doc.type === "quantity_limit") snap.limits = doc.config.limits
    if (doc.type === "required_license") snap.requiredLicenses = doc.config.requirements
    if (doc.type === "document_expiry") snap.expiry = { ...snap.expiry, ...doc.config }
    if (doc.type === "suspicious_pattern") snap.suspicious = { ...snap.suspicious, ...doc.config }
  }
  await redis.set("rules:active", JSON.stringify(snap), "EX", 60)
  return snap
}
// Regulatory rules decide what guests/buyers may see: drop cached public pages as well.
export const invalidateRules = async () => { await redis.del("rules:active"); await bumpCatalogVersion() }
