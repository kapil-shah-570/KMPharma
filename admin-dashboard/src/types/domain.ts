import type { ID, ISODate } from "./api"

/* ------------------------------- Shared ------------------------------- */
export interface Address { line1: string; line2?: string; country: string; province: string; district: string; city: string; postalCode?: string }
export interface FileRef { id: ID; url: string; name: string; mimeType: string; size: number }
export interface Actor { id: ID; name: string; role?: string }
export type OrgStatus = "pending" | "verified" | "rejected" | "suspended" | "expired" | "documents_requested"

/* ------------------------------- Admin users ------------------------------- */
export type AdminRole =
  | "super_admin" | "platform_admin" | "compliance_admin" | "seller_verification" | "buyer_verification"
  | "product_admin" | "finance_admin" | "support_admin" | "logistics_admin"

export interface AdminUser {
  id: ID
  name: string
  email: string
  phone?: string
  role: AdminRole
  roleId?: ID
  permissions: string[]
  status: "active" | "invited" | "suspended"
  twoFactorEnabled: boolean
  lastLoginAt?: ISODate
  lastLoginIp?: string
  createdAt: ISODate
}
export type User = AdminUser

export interface AdminRoleDef { id: ID; key: string; name: string; description?: string; permissions: string[]; system: boolean; userCount: number }

export interface LoginEvent { id: ID; user?: Actor; email: string; success: boolean; reason?: string; ip: string; userAgent: string; location?: string; mfa: boolean; createdAt: ISODate }
export interface Session { id: ID; device: string; ip: string; location?: string; current: boolean; lastActiveAt: ISODate; createdAt: ISODate }

/** Append-only audit entry. `hash` chains to `prevHash`; backend exposes chain verification. */
export interface AuditEntry {
  id: ID
  seq: number
  actor: Actor & { type: "admin" | "seller" | "buyer" | "system" }
  action: string
  entity: { type: string; id: ID; label?: string }
  reason?: string
  changes?: { field: string; from: unknown; to: unknown }[]
  ip?: string
  stepUp: boolean
  hash: string
  prevHash: string
  createdAt: ISODate
}

/* ------------------------------- Organizations ------------------------------- */
export interface LicenseDocument {
  id: ID
  orgId: ID
  orgType: "company" | "buyer"
  orgName: string
  type: string
  number: string
  issuedBy?: string
  issuedAt?: ISODate
  expiresAt?: ISODate
  branchId?: ID
  fileId: ID
  fileName: string
  mimeType: string
  status: "pending" | "verified" | "rejected" | "expired"
  /** How validity was established. Upload alone is never sufficient. */
  verification?: { method: "registry_lookup" | "issuer_confirmation" | "manual_inspection"; reference?: string; notes?: string; verifiedBy: Actor; verifiedAt: ISODate }
  rejectionReason?: string
  submittedAt: ISODate
}

export interface Company {
  id: ID
  legalName: string
  type: "manufacturer" | "pharmaceutical_company" | "authorized_distributor"
  registrationNumber: string
  panVatNumber: string
  address: Address
  officialEmail: string
  phone: string
  website?: string
  logoUrl?: string
  contactPerson: { name: string; designation: string; email: string; phone: string }
  status: OrgStatus
  statusReason?: string
  licenses: LicenseDocument[]
  nextLicenseExpiry?: ISODate
  stats: { products: number; activeProducts: number; orders: number; gmv: number; employees: number; rating?: number }
  plan?: { id: ID; name: string }
  commissionRuleId?: ID
  riskFlags: RiskFlag[]
  createdAt: ISODate
  verifiedAt?: ISODate
}

export type BuyerType = "retail_pharmacy" | "medical_store" | "hospital" | "clinic" | "nursing_home" | "wholesaler" | "distributor" | "diagnostic_center" | "healthcare_institution"

export interface Eligibility { otc: boolean; prescription: boolean; controlled: boolean; narcotic: boolean; wholesaleResale: boolean }

export interface Buyer {
  id: ID
  legalName: string
  type: BuyerType
  registrationNumber: string
  panVatNumber: string
  address: Address
  email: string
  phone: string
  contactPerson: { name: string; designation: string; email: string; phone: string }
  status: OrgStatus
  statusReason?: string
  licenses: LicenseDocument[]
  branches: { id: ID; name: string; code: string; city: string; licenseNumber?: string; status: string }[]
  /** Derived from licenses by regulatory rules */
  eligibility: Eligibility
  /** Admin overrides (restrict only; cannot exceed license-derived eligibility) */
  eligibilityOverrides?: Partial<Eligibility>
  purchaseLimits?: { monthlyValue?: number; controlledMonthlyQty?: number; perOrderValue?: number }
  stats: { orders: number; spend: number; employees: number; lastOrderAt?: ISODate }
  riskFlags: RiskFlag[]
  riskScore: number
  createdAt: ISODate
  verifiedAt?: ISODate
}

export interface RiskFlag {
  id: ID
  severity: "low" | "medium" | "high"
  type: string
  description: string
  status: "open" | "resolved"
  raisedBy: Actor | { id: "system"; name: "System" }
  createdAt: ISODate
  resolvedAt?: ISODate
  resolution?: string
}

/* ------------------------------- Catalogue ------------------------------- */
export type ProductStatus = "draft" | "pending_approval" | "active" | "inactive" | "rejected" | "suspended" | "discontinued"

export interface AdminProduct {
  id: ID
  name: string
  brandName: string
  genericName: string
  genericId?: ID
  brandId?: ID
  manufacturer: string
  company: { id: ID; name: string }
  category: { id: ID; name: string }
  strength: string
  dosageForm: string
  packageSize: string
  sku: string
  gtin?: string
  images: (FileRef & { reviewStatus: "pending" | "approved" | "rejected" })[]
  registrationNumber?: string
  registration?: { status: "unverified" | "verified" | "invalid" | "expired"; expiresAt?: ISODate; verifiedBy?: Actor; verifiedAt?: ISODate; method?: string }
  prescriptionClass: "otc" | "prescription" | "controlled" | "narcotic"
  restricted: boolean
  restriction?: { reason: string; allowedBuyerTypes?: BuyerType[] }
  mrp?: number
  wholesalePrice: number
  status: ProductStatus
  statusReason?: string
  variants: { id: ID; name: string; sku: string; packageSize: string; wholesalePrice: number; status: "active" | "inactive" | "suspended" }[]
  duplicateScore?: number
  submittedAt?: ISODate
  createdAt: ISODate
  updatedAt: ISODate
}

export interface ProductChange { id: ID; version: number; actor: Actor & { type: string }; changes: { field: string; from: unknown; to: unknown }[]; note?: string; createdAt: ISODate }
export interface DuplicateCandidate { product: Pick<AdminProduct, "id" | "name" | "brandName" | "genericName" | "strength" | "dosageForm" | "packageSize" | "gtin" | "registrationNumber" | "company" | "status">; score: number; matchedOn: string[] }

export interface Category { id: ID; name: string; slug: string; parentId?: ID; kind: "medicine" | "medical_equipment" | "healthcare_supply"; position: number; active: boolean; productCount: number; children?: Category[] }
export interface MasterItem { id: ID; name: string; code?: string; description?: string; active: boolean; [k: string]: unknown }

/* ------------------------------- Compliance ------------------------------- */
export interface RegulatoryRule {
  id: ID
  key: string
  name: string
  type: "eligibility_matrix" | "quantity_limit" | "required_license" | "document_expiry" | "suspicious_pattern"
  config: Record<string, unknown>
  version: number
  active: boolean
  effectiveFrom: ISODate
  updatedBy: Actor
  updatedAt: ISODate
}

export interface SuspiciousTransaction {
  id: ID
  order: { id: ID; number: string }
  buyer: { id: ID; name: string }
  seller: { id: ID; name: string }
  rule: { key: string; name: string }
  severity: "low" | "medium" | "high"
  details: string
  amount: number
  status: "open" | "under_review" | "cleared" | "escalated" | "reported"
  assignee?: Actor
  createdAt: ISODate
}

export interface ComplianceSummary {
  pendingLicenseReviews: number
  licensesExpiring30d: number
  expiredLicenses: number
  pendingRegistrations: number
  registrationsExpiring30d: number
  restrictedProducts: number
  openSuspicious: number
  openRecalls: number
  auditChainIntact: boolean
}

/* ------------------------------- Orders ------------------------------- */
export interface MasterOrder {
  id: ID
  number: string
  poNumber?: string
  buyer: { id: ID; name: string; type: BuyerType }
  subOrders: SubOrder[]
  total: number
  currency: string
  paymentStatus: "unpaid" | "partially_paid" | "paid" | "refunded" | "credit" | "failed"
  status: string
  onHold: boolean
  holdReason?: string
  placedAt: ISODate
}

export interface SubOrder {
  id: ID
  number: string
  seller: { id: ID; name: string }
  status: string
  paymentStatus: string
  deliveryStatus: string
  items: { id: ID; productId: ID; productName: string; quantity: number; fulfilledQty: number; unitPrice: number; total: number; prescriptionClass: string }[]
  subtotal: number
  tax: number
  shipping: number
  commission: number
  total: number
  shipments: { id: ID; number: string; status: string; trackingNumber?: string; coldChain: boolean }[]
  timeline: { id: ID; status: string; note?: string; actor?: Actor & { side: string }; createdAt: ISODate }[]
  cancellationRequest?: { reason: string; status: string; requestedAt: ISODate }
}

export interface AdminReturn { id: ID; number: string; order: { id: ID; number: string }; buyer: { id: ID; name: string }; seller: { id: ID; name: string }; type: "return" | "replacement" | "damage_report"; items: { productName: string; quantity: number; reason: string; batchNumber?: string }[]; status: string; attachments: FileRef[]; createdAt: ISODate }

/* ------------------------------- Disputes ------------------------------- */
export interface Dispute {
  id: ID
  number: string
  category: "buyer_complaint" | "seller_complaint" | "payment" | "delivery" | "product_discrepancy" | "return"
  raisedBy: "buyer" | "seller"
  order?: { id: ID; number: string }
  buyer: { id: ID; name: string }
  seller: { id: ID; name: string }
  subject: string
  description: string
  amount?: number
  status: "open" | "under_review" | "awaiting_party" | "escalated" | "resolved" | "closed"
  escalationLevel: 0 | 1 | 2
  assignee?: Actor
  messages: { id: ID; author: string; side: "buyer" | "seller" | "admin"; message: string; attachments: FileRef[]; createdAt: ISODate }[]
  internalNotes: { id: ID; author: Actor; note: string; createdAt: ISODate }[]
  evidence: (FileRef & { uploadedBy: string })[]
  resolution?: { decision: "favour_buyer" | "favour_seller" | "split" | "no_action"; refundAmount?: number; summary: string; decidedBy: Actor; decidedAt: ISODate }
  slaDueAt?: ISODate
  createdAt: ISODate
}

/* ------------------------------- Finance ------------------------------- */
export interface CommissionRule {
  id: ID
  name: string
  scope: "global" | "category" | "seller" | "plan"
  scopeRef?: { id: ID; name: string }
  type: "percentage" | "fixed"
  value: number
  minFee?: number
  maxFee?: number
  transactionFee?: { percentage?: number; fixed?: number }
  priority: number
  version: number
  effectiveFrom: ISODate
  effectiveTo?: ISODate
  status: "scheduled" | "active" | "superseded" | "inactive"
  createdBy: Actor
  createdAt: ISODate
}

export interface CommissionLedgerEntry { id: ID; subOrder: { id: ID; number: string }; seller: { id: ID; name: string }; category?: string; base: number; rule: { id: ID; name: string; version: number }; rate: string; commission: number; transactionFee: number; createdAt: ISODate }

export interface PaymentTxn {
  id: ID
  reference: string
  gateway: string
  gatewayRef?: string
  order?: { id: ID; number: string }
  buyer?: { id: ID; name: string }
  type: "order_payment" | "subscription" | "refund" | "payout"
  amount: number
  fee: number
  status: "pending" | "success" | "failed" | "refunded" | "disputed"
  failureReason?: string
  reconciled: boolean
  createdAt: ISODate
}

export interface Refund { id: ID; reference: string; order: { id: ID; number: string }; buyer: { id: ID; name: string }; seller: { id: ID; name: string }; amount: number; reason: string; status: "requested" | "approved" | "processing" | "completed" | "rejected" | "failed"; createdAt: ISODate }

export interface SellerBalance { seller: { id: ID; name: string }; available: number; pending: number; onHold: number; lifetimeGross: number; lifetimeCommission: number; lastPayoutAt?: ISODate; id: ID }

export interface Settlement {
  id: ID
  number: string
  seller: { id: ID; name: string }
  periodStart: ISODate
  periodEnd: ISODate
  gross: number
  commission: number
  fees: number
  refunds: number
  adjustments: number
  netPayout: number
  status: "draft" | "pending_approval" | "approved" | "processing" | "paid" | "on_hold" | "failed"
  approvals: { approver: Actor; decision: "approved" | "rejected"; comment?: string; at: ISODate }[]
  /** Maker: the approver (checker) must be a different administrator. */
  preparedBy?: Actor
  holdReason?: string
  bankTransfer?: { bank: string; reference: string; amount: number; transferredAt: ISODate; proof?: FileRef; recordedBy: Actor }
  createdAt: ISODate
}

export interface Adjustment { id: ID; number: string; target: { type: "settlement" | "payment" | "invoice" | "seller_balance"; id: ID; label: string }; amount: number; direction: "credit" | "debit"; reason: string; status: "pending_approval" | "approved" | "rejected" | "posted"; createdBy: Actor; approvedBy?: Actor; createdAt: ISODate }

export interface ReconciliationRun { id: ID; gateway: string; periodStart: ISODate; periodEnd: ISODate; statementFile?: FileRef; matched: number; unmatchedGateway: number; unmatchedPlatform: number; amountDifference: number; status: "processing" | "completed" | "failed"; createdBy: Actor; createdAt: ISODate }
export interface ReconciliationItem { id: ID; side: "gateway_only" | "platform_only" | "amount_mismatch"; gatewayRef?: string; platformRef?: string; gatewayAmount?: number; platformAmount?: number; date: ISODate; status: "open" | "resolved"; resolution?: string }

/* ------------------------------- Subscriptions ------------------------------- */
export interface Plan {
  id: ID
  name: string
  tier: "free" | "starter" | "professional" | "enterprise"
  priceMonthly: number
  priceYearly: number
  limits: { products?: number; employees?: number; warehouses?: number; featuredSlots?: number; apiAccess: boolean; rfqAccess: boolean; analytics: "basic" | "advanced" }
  commissionDiscountPct?: number
  active: boolean
  subscriberCount: number
  version: number
}

export interface Subscription { id: ID; company: { id: ID; name: string }; plan: { id: ID; name: string; tier: Plan["tier"] }; billingCycle: "monthly" | "yearly"; status: "trialing" | "active" | "past_due" | "cancelled" | "expired"; currentPeriodEnd: ISODate; autoRenew: boolean; amount: number; createdAt: ISODate }
export interface SubscriptionInvoice { id: ID; number: string; company: { id: ID; name: string }; plan: string; amount: number; tax: number; status: "issued" | "paid" | "overdue" | "void"; issuedAt: ISODate; dueAt: ISODate; paidAt?: ISODate }

/* ------------------------------- Promotions ------------------------------- */
export interface Placement { id: ID; kind: "featured_supplier" | "featured_product"; target: { id: ID; name: string; type: "company" | "product" }; slot: "home_hero" | "home_featured" | "category_top" | "search_top"; position: number; startsAt: ISODate; endsAt: ISODate; status: "scheduled" | "active" | "ended" | "blocked"; blockedReason?: string; impressions: number; clicks: number }
export interface Banner { id: ID; title: string; subtitle?: string; ctaLabel?: string; image: FileRef; linkUrl?: string; audience: "all" | "buyers" | "sellers" | "guests"; buyerTypes?: BuyerType[]; startsAt: ISODate; endsAt: ISODate; status: "draft" | "scheduled" | "active" | "ended"; position: number; impressions: number; clicks: number }
export interface Coupon { id: ID; code: string; description?: string; type: "percentage" | "fixed"; value: number; maxDiscount?: number; minOrderValue?: number; usageLimit?: number; perBuyerLimit?: number; usedCount: number; fundedBy: "platform" | "seller"; startsAt: ISODate; endsAt: ISODate; status: "active" | "scheduled" | "expired" | "disabled" }
export interface SellerPromotion { id: ID; name: string; company: { id: ID; name: string }; type: string; campaign: string; value?: number; productCount: number; startsAt: ISODate; endsAt: ISODate; status: "pending_approval" | "active" | "rejected" | "scheduled" | "expired" | "paused"; complianceWarnings: string[]; createdAt: ISODate }

/* ------------------------------- Logistics ------------------------------- */
export interface SellerWarehouse { id: ID; name: string; code: string; company: { id: ID; name: string }; city: string; coldChain: boolean; coldChainVerified: boolean; status: "active" | "inactive" | "suspended"; lastInspectionAt?: ISODate }
export interface LogisticsPartner { id: ID; name: string; type: "logistics" | "courier" | "last_mile"; phone: string; email?: string; coldChainCapable: boolean; coverage: string[]; status: "active" | "inactive" | "suspended"; metrics?: { shipments: number; onTimeRate: number; excursionRate: number } }
export interface AdminShipment { id: ID; number: string; subOrder: { id: ID; number: string }; seller: { id: ID; name: string }; buyer: { id: ID; name: string }; partner?: { id: ID; name: string }; trackingNumber?: string; coldChain: boolean; status: string; excursions: number; events: { status: string; location?: string; note?: string; createdAt: ISODate }[]; createdAt: ISODate; deliveredAt?: ISODate }
export interface TemperatureExcursion { id: ID; shipment: { id: ID; number: string }; seller: { id: ID; name: string }; product?: string; minTempC: number; maxTempC: number; recordedMin: number; recordedMax: number; durationMinutes: number; status: "open" | "investigating" | "product_quarantined" | "closed"; resolution?: string; detectedAt: ISODate }

/* ------------------------------- Recalls ------------------------------- */
export interface Recall {
  id: ID
  number: string
  initiatedBy: "seller" | "platform" | "regulator"
  company: { id: ID; name: string }
  product: { id: ID; name: string }
  batchNumbers: string[]
  severity: "class_i" | "class_ii" | "class_iii"
  reason: string
  quarantineInstructions?: string
  status: "initiated" | "notifying" | "in_progress" | "completed" | "closed"
  affectedBuyers: number
  notified: number
  acknowledged: number
  quarantined: number
  returnedQty: number
  totalQty: number
  regulatoryReports: { id: ID; authority: string; reference: string; submittedAt: ISODate; file?: FileRef; recordedBy: Actor }[]
  initiatedAt: ISODate
  closedAt?: ISODate
}
export interface RecallBuyer { id: ID; buyer: { id: ID; name: string; type: BuyerType }; orders: string[]; batchNumbers: string[]; quantity: number; notifiedAt?: ISODate; acknowledgedAt?: ISODate; quarantinedQty?: number; returnedQty?: number; status: "pending" | "notified" | "acknowledged" | "quarantined" | "returned" | "unreachable" }

/* ------------------------------- Communication ------------------------------- */
export interface Ticket { id: ID; number: string; requester: { id: ID; name: string; orgName: string; side: "buyer" | "seller" }; subject: string; category: string; priority: "low" | "medium" | "high" | "urgent"; status: "open" | "in_progress" | "awaiting_reply" | "resolved" | "closed"; assignee?: Actor; messages: { id: ID; author: { name: string; side: "buyer" | "seller" | "admin" }; text: string; internal: boolean; attachments: FileRef[]; createdAt: ISODate }[]; slaDueAt?: ISODate; createdAt: ISODate }
export interface Announcement { id: ID; title: string; body: string; audience: "all" | "buyers" | "sellers" | "admins"; buyerTypes?: BuyerType[]; channels: ("in_app" | "email" | "sms")[]; scheduledAt?: ISODate; sentAt?: ISODate; status: "draft" | "scheduled" | "sent" | "cancelled"; stats?: { recipients: number; delivered: number; opened: number }; createdBy: Actor }
export interface NotificationTemplate { id: ID; key: string; name: string; channel: "email" | "sms" | "in_app"; subject?: string; body: string; variables: string[]; active: boolean; version: number; updatedAt: ISODate }
export interface AppNotification { id: ID; type: string; title: string; body: string; link?: string; read: boolean; createdAt: ISODate }

/* ------------------------------- Settings ------------------------------- */
export interface PlatformSettings {
  marketplace: { name: string; country: string; currency: string; timezone: string; supportEmail: string; supportPhone: string }
  tax: { vatRate: number; vatInclusiveDisplay: boolean; tdsOnPayoutPct: number; taxRegistrationNumber: string }
  policies: { product: string; seller: string; buyer: string; returnWindowDays: number; minShelfLifeMonths: number; publicPricing?: boolean }
  commission: { defaultRuleId?: ID; settlementCycle: "weekly" | "biweekly" | "monthly"; payoutHoldDays: number; minPayout: number }
  notifications: { emailFrom: string; smsSenderId: string; adminAlertEmails: string[] }
  security: { sessionTimeoutMinutes: number; idleTimeoutMinutes: number; passwordMinLength: number; mfaRequiredForAdmins: true; mfaRequiredForSellers: boolean; mfaRequiredForBuyers: boolean; ipAllowlist: string[]; maxLoginAttempts: number }
  api: { rateLimitPerMinute: number; webhookRetries: number; gateways: { id: string; name: string; enabled: boolean; mode: "test" | "live"; merchantIdMasked: string }[] }
  maintenance: { enabled: boolean; message: string; allowAdmins: boolean; scheduledEnd?: ISODate }
  updatedAt: ISODate
  updatedBy: Actor
}
