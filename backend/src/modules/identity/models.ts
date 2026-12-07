// Must come first: registers the global serialization plugin (id, money, private fields) before schemas compile.
import "../../lib/mongo.js"
import mongoose, { Schema, type InferSchemaType, type HydratedDocument } from "mongoose"

const AddressSchema = new Schema({
  line1: { type: String, required: true, maxlength: 200 }, line2: { type: String, maxlength: 200 }, country: { type: String, required: true },
  province: { type: String, required: true }, district: { type: String, required: true }, city: { type: String, required: true }, postalCode: String,
}, { _id: false })
export { AddressSchema }

/* ------------------------------- User ------------------------------- */
const UserSchema = new Schema({
  kind: { type: String, enum: ["seller", "buyer", "admin"], required: true, index: true },
  name: { type: String, required: true, trim: true, maxlength: 120 },
  email: { type: String, required: true, lowercase: true, trim: true, maxlength: 200 },
  phone: { type: String, maxlength: 30 },
  avatarUrl: String,
  passwordHash: { type: String, required: true, private: true },
  passwordChangedAt: Date,
  emailVerified: { type: Boolean, default: false },
  phoneVerified: { type: Boolean, default: false },
  mfa: {
    enabled: { type: Boolean, default: false },
    secretEnc: { type: String, private: true },
    pendingSecretEnc: { type: String, private: true },
    recoveryCodeHashes: { type: [String], private: true, default: [] },
  },
  status: { type: String, enum: ["active", "invited", "disabled", "suspended"], default: "active", index: true },
  failedLogins: { type: Number, default: 0, private: true },
  lockedUntil: { type: Date, private: true },
  lastLoginAt: Date,
  lastLoginIp: String,
  /** Google account subject ("sub" claim) once the user signs in with Google; immutable per user. */
  googleSub: { type: String, private: true },
  notificationPrefs: { type: Schema.Types.Mixed, default: {} },
}, { timestamps: true })
UserSchema.index({ kind: 1, email: 1 }, { unique: true })
UserSchema.index({ kind: 1, googleSub: 1 }, { unique: true, partialFilterExpression: { googleSub: { $type: "string" } } })
export const User = mongoose.model("User", UserSchema)
export type UserDoc = HydratedDocument<InferSchemaType<typeof UserSchema>>

/* ------------------------------- Session (refresh-token family) ------------------------------- */
const SessionSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
  portal: { type: String, enum: ["seller", "buyer", "admin"], required: true },
  /** sha256 of the current refresh secret; rotated on every refresh */
  tokenHash: { type: String, required: true, private: true },
  device: String,
  ip: String,
  userAgent: String,
  lastActiveAt: { type: Date, default: Date.now },
  expiresAt: { type: Date, required: true },
  revokedAt: Date,
  revokedReason: String,
}, { timestamps: true })
SessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 7 * 86400 })
SessionSchema.index({ userId: 1, revokedAt: 1 })
export const Session = mongoose.model("Session", SessionSchema)

/* ------------------------------- One-time tokens (email verify, reset, invite) ------------------------------- */
const TokenSchema = new Schema({
  kind: { type: String, enum: ["email_verify", "password_reset", "invite", "phone_otp", "mfa_enrolment"], required: true },
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
  tokenHash: { type: String, required: true, unique: true },
  attempts: { type: Number, default: 0 },
  expiresAt: { type: Date, required: true },
  usedAt: Date,
})
TokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 })
TokenSchema.index({ userId: 1, kind: 1 })
export const OneTimeToken = mongoose.model("OneTimeToken", TokenSchema)

/* ------------------------------- Organization ------------------------------- */
export const SELLER_TYPES = ["manufacturer", "pharmaceutical_company", "authorized_distributor"] as const
export const BUYER_TYPES = ["retail_pharmacy", "medical_store", "hospital", "clinic", "nursing_home", "wholesaler", "distributor", "diagnostic_center", "healthcare_institution"] as const

const RiskFlagSchema = new Schema({
  severity: { type: String, enum: ["low", "medium", "high"], required: true },
  type: { type: String, required: true }, description: { type: String, required: true },
  status: { type: String, enum: ["open", "resolved"], default: "open" },
  raisedBy: { id: String, name: String }, resolution: String, resolvedAt: Date,
}, { timestamps: { createdAt: true, updatedAt: false } })

const OrganizationSchema = new Schema({
  kind: { type: String, enum: ["seller", "buyer"], required: true, index: true },
  type: { type: String, enum: [...SELLER_TYPES, ...BUYER_TYPES], required: true },
  legalName: { type: String, required: true, trim: true, maxlength: 200 },
  slug: { type: String, unique: true, sparse: true },
  registrationNumber: { type: String, required: true },
  panVatNumber: { type: String, required: true },
  address: { type: AddressSchema, required: true },
  email: { type: String, required: true, lowercase: true },
  phone: { type: String, required: true },
  website: String,
  logoFileId: { type: Schema.Types.ObjectId, ref: "File" },
  about: String,
  contactPerson: { name: String, designation: String, email: String, phone: String },
  status: { type: String, enum: ["draft", "pending", "documents_requested", "verified", "rejected", "suspended", "expired"], default: "draft", index: true },
  statusReason: String,
  verifiedAt: Date,
  /** Buyers: purchase eligibility derived from verified licenses + rules. Admin overrides can only restrict. */
  eligibility: { otc: { type: Boolean, default: false }, prescription: { type: Boolean, default: false }, controlled: { type: Boolean, default: false }, narcotic: { type: Boolean, default: false }, wholesaleResale: { type: Boolean, default: false } },
  eligibilityOverrides: { type: Schema.Types.Mixed, default: {} },
  purchaseLimits: { monthlyValue: { type: Number, money: true }, perOrderValue: { type: Number, money: true }, controlledMonthlyQty: Number },
  riskFlags: { type: [RiskFlagSchema], default: [] },
  riskScore: { type: Number, default: 0 },
  currency: { type: String, default: "NPR" },
  planId: { type: Schema.Types.ObjectId, ref: "Plan" },
  minOrderValue: { type: Number, money: true },
  deliveryRegions: [String],
  purchaseApproval: { enabled: { type: Boolean, default: false } },
  payoutAccount: {
    bankName: String, accountName: String, accountNumberEnc: { type: String, private: true }, accountNumberMasked: String, branch: String, swiftCode: String,
    verified: { type: Boolean, default: false },
  },
}, { timestamps: true })
OrganizationSchema.index({ legalName: "text" })
OrganizationSchema.index({ kind: 1, status: 1, createdAt: -1 })
export const Organization = mongoose.model("Organization", OrganizationSchema)
export type OrgDoc = HydratedDocument<InferSchemaType<typeof OrganizationSchema>>

/* ------------------------------- Members & roles ------------------------------- */
const MemberSchema = new Schema({
  orgId: { type: Schema.Types.ObjectId, ref: "Organization", index: true },
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true, unique: true },
  portal: { type: String, enum: ["seller", "buyer", "admin"], required: true },
  role: { type: String, required: true },
  roleId: { type: Schema.Types.ObjectId, ref: "Role" },
  /** Effective permissions (role preset, possibly narrowed). */
  permissions: { type: [String], default: [] },
  /** Optional scoping: buyers → branches, sellers → warehouses. Empty = all. */
  branchIds: [{ type: Schema.Types.ObjectId }],
  warehouseIds: [{ type: Schema.Types.ObjectId }],
  invitedBy: { type: Schema.Types.ObjectId, ref: "User" },
}, { timestamps: true })
MemberSchema.index({ portal: 1, role: 1 })  // admin notifications
export const Member = mongoose.model("Member", MemberSchema)

const RoleSchema = new Schema({
  portal: { type: String, enum: ["seller", "buyer", "admin"], required: true },
  orgId: { type: Schema.Types.ObjectId, ref: "Organization" },
  key: { type: String, required: true },
  name: { type: String, required: true },
  description: String,
  permissions: [String],
  system: { type: Boolean, default: false },
}, { timestamps: true })
RoleSchema.index({ portal: 1, orgId: 1, key: 1 }, { unique: true })
export const Role = mongoose.model("Role", RoleSchema)

/* ------------------------------- Licenses ------------------------------- */
const LicenseSchema = new Schema({
  orgId: { type: Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
  orgKind: { type: String, enum: ["seller", "buyer"], required: true },
  type: { type: String, required: true },
  number: { type: String, required: true, trim: true },
  issuedBy: String,
  issuedAt: Date,
  expiresAt: { type: Date, index: true },
  branchId: { type: Schema.Types.ObjectId },
  fileId: { type: Schema.Types.ObjectId, ref: "File", required: true },
  status: { type: String, enum: ["pending", "verified", "rejected", "expired", "withdrawn"], default: "pending", index: true },
  verification: { method: { type: String, enum: ["registry_lookup", "issuer_confirmation", "manual_inspection"] }, reference: String, notes: String, verifiedBy: { id: String, name: String }, verifiedAt: Date },
  rejectionReason: String,
  submittedAt: { type: Date, default: Date.now },
}, { timestamps: true })
LicenseSchema.index({ orgId: 1, status: 1 })
LicenseSchema.index({ status: 1, expiresAt: 1 })  // license-expiry job
export const License = mongoose.model("License", LicenseSchema)

/* ------------------------------- Branches & addresses ------------------------------- */
const BranchSchema = new Schema({
  orgId: { type: Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
  name: { type: String, required: true }, code: { type: String, required: true },
  address: { type: AddressSchema, required: true }, phone: String, email: String, licenseNumber: String,
  isDefault: { type: Boolean, default: false }, isHeadOffice: { type: Boolean, default: false },
  status: { type: String, enum: ["pending", "active", "inactive", "suspended"], default: "active" },
}, { timestamps: true })
BranchSchema.index({ orgId: 1, code: 1 }, { unique: true })
export const Branch = mongoose.model("Branch", BranchSchema)

const DeliveryAddressSchema = new Schema({
  orgId: { type: Schema.Types.ObjectId, required: true, index: true },
  branchId: { type: Schema.Types.ObjectId, ref: "Branch", required: true, index: true },
  label: { type: String, required: true }, contactName: { type: String, required: true }, contactPhone: { type: String, required: true },
  line1: String, line2: String, country: String, province: String, district: String, city: String, postalCode: String,
  isDefault: { type: Boolean, default: false },
}, { timestamps: true })
export const DeliveryAddress = mongoose.model("DeliveryAddress", DeliveryAddressSchema)
