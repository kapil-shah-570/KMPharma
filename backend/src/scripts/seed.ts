/**
 * Idempotent bootstrap: platform settings, system roles, regulatory rules, categories, default commission rule,
 * and the first super admin (from SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD). Safe to re-run.
 * The super admin must enrol MFA on first login (admin MFA is mandatory).
 */
import argon2 from "argon2"
import mongoose from "mongoose"
import { logger } from "../lib/logger.js"
import { connectMongo } from "../lib/mongo.js"
import { redis } from "../lib/redis.js"
import { Category } from "../modules/catalog/catalog.models.js"
import { DEFAULT_RULES, RegulatoryRule } from "../modules/compliance/rules.model.js"
import { CommissionRule } from "../modules/finance/finance.models.js"
import { Member, Role, User } from "../modules/identity/models.js"
import { ROLE_PRESETS, type Portal } from "../modules/identity/permissions.js"
import { NotificationTemplate } from "../modules/notifications/notification.model.js"
import { PlatformSettings } from "../modules/settings/settings.model.js"

const CATEGORIES = ["Analgesics & Antipyretics", "Antibiotics", "Antidiabetics", "Cardiovascular", "Respiratory", "Gastrointestinal", "Dermatology", "Vitamins & Supplements", "Vaccines & Biologicals", "Oncology", "Neurology & Psychiatry", "Ophthalmic & ENT", "Hormones & Endocrine", "Anti-infectives (Other)", "Intravenous Fluids"]
const EQUIPMENT = ["Diagnostic Equipment", "Surgical Supplies", "Medical Consumables", "Personal Protective Equipment"]
const slug = (s: string) => s.toLowerCase().replace(/&/g, "and").replace(/[^\w\s-]/g, "").trim().replace(/\s+/g, "-")

async function main() {
  await connectMongo()
  await PlatformSettings.updateOne({ _id: "platform" }, { $setOnInsert: { _id: "platform" } }, { upsert: true })

  for (const portal of Object.keys(ROLE_PRESETS) as Portal[]) {
    for (const [key, permissions] of Object.entries(ROLE_PRESETS[portal])) {
      await Role.updateOne({ portal, orgId: null, key }, { $set: { name: key.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()), permissions, system: true } }, { upsert: true })
    }
  }

  const ruleDefs = [
    { key: "eligibility_matrix", name: "Buyer type × product class eligibility", type: "eligibility_matrix", config: { matrix: DEFAULT_RULES.matrix } },
    { key: "required_licenses", name: "Required licenses by organization type", type: "required_license", config: { requirements: DEFAULT_RULES.requiredLicenses } },
    { key: "quantity_limits", name: "Controlled substance quantity limits", type: "quantity_limit", config: { limits: DEFAULT_RULES.limits } },
    { key: "document_expiry", name: "License expiry handling", type: "document_expiry", config: DEFAULT_RULES.expiry },
    { key: "suspicious_patterns", name: "Suspicious activity thresholds", type: "suspicious_pattern", config: DEFAULT_RULES.suspicious },
  ]
  for (const r of ruleDefs) if (!(await RegulatoryRule.exists({ key: r.key }))) await RegulatoryRule.create({ ...r, version: 1, reason: "Initial configuration", updatedBy: { id: "system", name: "Seed" } })

  let pos = 0
  for (const name of CATEGORIES) await Category.updateOne({ slug: slug(name) }, { $setOnInsert: { name, slug: slug(name), kind: "medicine", position: pos++ } }, { upsert: true })
  for (const name of EQUIPMENT) await Category.updateOne({ slug: slug(name) }, { $setOnInsert: { name, slug: slug(name), kind: name.includes("Equipment") ? "medical_equipment" : "healthcare_supply", position: pos++ } }, { upsert: true })

  if (!(await CommissionRule.exists({ scope: "global" }))) await CommissionRule.create({ ruleKey: "global_default", name: "Platform default", scope: "global", type: "percentage", value: 3, minFee: 1000, priority: 1, version: 1, effectiveFrom: new Date("2024-01-01"), reason: "Initial default", createdBy: { id: "system", name: "Seed" } })

  const templates = [
    { key: "order.new", channel: "email", name: "New order", subject: "New order {{title}}", body: "{{body}}" },
    { key: "license.expiring", channel: "email", name: "License expiring", subject: "{{title}}", body: "{{body}}\n\nUpload a renewed license in your dashboard." },
    { key: "recall.notice", channel: "sms", name: "Recall notice", body: "KM Pharma RECALL: {{title}}. {{body}}" },
  ]
  for (const t of templates) await NotificationTemplate.updateOne({ key: t.key, channel: t.channel }, { $setOnInsert: { ...t, active: true } }, { upsert: true })

  const email = process.env.SEED_ADMIN_EMAIL?.toLowerCase()
  const password = process.env.SEED_ADMIN_PASSWORD
  if (email && password) {
    if (password.length < 12) throw new Error("SEED_ADMIN_PASSWORD must be at least 12 characters")
    const existing = await User.findOne({ kind: "admin", email })
    if (!existing) {
      const u = await User.create({ kind: "admin", name: process.env.SEED_ADMIN_NAME ?? "Super Admin", email, passwordHash: await argon2.hash(password, { type: argon2.argon2id }), status: "active", emailVerified: true })
      await Member.create({ userId: u._id, portal: "admin", role: "super_admin", permissions: [...ROLE_PRESETS.admin.super_admin] })
      logger.info({ email }, "super admin created. MFA enrolment is required at first login")
    } else logger.info({ email }, "super admin already exists")
  } else logger.warn("SEED_ADMIN_EMAIL/SEED_ADMIN_PASSWORD not set; no admin created")

  logger.info("seed complete")
}

main().then(() => Promise.allSettled([mongoose.disconnect(), redis.quit()])).then(() => process.exit(0)).catch((e) => { logger.error({ err: e }, "seed failed"); process.exit(1) })
