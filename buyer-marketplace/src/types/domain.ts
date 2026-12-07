import type { ID, ISODate } from "./api"

/* ------------------------------- Shared ------------------------------- */

export interface Address {
  line1: string
  line2?: string
  country: string
  province: string
  district: string
  city: string
  postalCode?: string
}

export interface FileRef {
  id: ID
  url: string
  name: string
  mimeType: string
  size: number
}

export type OrgStatus = "pending" | "verified" | "rejected" | "suspended" | "expired"

export interface LicenseDocument {
  id: ID
  type: "business_license" | "pharmacy_license" | "institutional_license" | "wholesale_license" | "narcotic_license" | "other_certificate"
  number: string
  issuedBy?: string
  issuedAt?: ISODate
  expiresAt?: ISODate
  branchId?: ID
  file: FileRef
  status: "pending" | "verified" | "rejected" | "expired"
  rejectionReason?: string
}

/* ------------------------------- Buyer org ------------------------------- */

export type BuyerType =
  | "retail_pharmacy"
  | "medical_store"
  | "hospital"
  | "clinic"
  | "nursing_home"
  | "wholesaler"
  | "distributor"
  | "diagnostic_center"
  | "healthcare_institution"

/** Computed by the backend from buyer type + verified licenses. */
export interface PurchaseEligibility {
  otc: boolean
  prescription: boolean
  controlled: boolean
  narcotic: boolean
  wholesaleResale: boolean
  restrictedCategoryIds: ID[]
}

export interface BuyerOrganization {
  id: ID
  legalName: string
  type: BuyerType
  registrationNumber: string
  panVatNumber: string
  address: Address
  email: string
  phone: string
  website?: string
  contactPerson: { name: string; designation: string; email: string; phone: string }
  status: OrgStatus
  statusReason?: string
  licenses: LicenseDocument[]
  eligibility: PurchaseEligibility
  purchaseApproval: { enabled: boolean }
  currency: string
  createdAt: ISODate
}

export type BuyerRole =
  | "owner"
  | "purchase_manager"
  | "purchaser"
  | "approver"
  | "branch_manager"
  | "inventory_manager"
  | "finance_manager"
  | "pharmacist"
  | "viewer"

export interface User {
  id: ID
  name: string
  email: string
  phone?: string
  avatarUrl?: string
  role: BuyerRole
  permissions: string[]
  branchIds: ID[]
  emailVerified: boolean
  phoneVerified: boolean
  twoFactorEnabled: boolean
  /** Google is connected as a sign-in method. */
  googleLinked?: boolean
  status: "active" | "invited" | "disabled"
  lastLoginAt?: ISODate
}

export type Employee = User

export interface Branch {
  id: ID
  name: string
  code: string
  address: Address
  phone?: string
  email?: string
  licenseNumber?: string
  isDefault: boolean
  status: "active" | "inactive"
}

export interface DeliveryAddress extends Address {
  id: ID
  branchId: ID
  label: string
  contactName: string
  contactPhone: string
  isDefault: boolean
}

export interface ApprovalRule {
  id: ID
  name: string
  branchIds: ID[]
  minAmount: number
  maxAmount?: number
  /** Restricted product classes that always need approval */
  appliesTo: ("all" | "controlled" | "narcotic" | "new_supplier")[]
  levels: { level: number; approverIds: ID[]; approvers?: { id: ID; name: string }[] }[]
  active: boolean
}

export interface Session {
  id: ID
  device: string
  ip: string
  location?: string
  current: boolean
  lastActiveAt: ISODate
}

/* ------------------------------- Catalog ------------------------------- */

export interface Category {
  id: ID
  slug: string
  name: string
  productCount?: number
  icon?: string
  parentId?: ID
}

export interface SupplierSummary {
  id: ID
  slug: string
  name: string
  logoUrl?: string
  type: "manufacturer" | "pharmaceutical_company" | "authorized_distributor"
  verified: boolean
  location: { city: string; province: string }
}

export interface Supplier extends SupplierSummary {
  about?: string
  verifiedAt?: ISODate
  memberSince: ISODate
  productCount: number
  categories: { id: ID; name: string }[]
  rating?: { average: number; count: number }
  metrics: { fulfilmentRate?: number; onTimeRate?: number; avgResponseHours?: number }
  licenses: { type: string; number: string; expiresAt?: ISODate; verified: boolean }[]
  deliveryRegions: string[]
  minOrderValue?: number
  isFavourite?: boolean
  isPreferred?: boolean
}

/** Price visibility is decided by the backend per viewer. */
export interface PriceInfo {
  visibility: "visible" | "login_required" | "verification_required" | "not_eligible"
  /** "public": standard list price shown to guests/unverified buyers; "buyer": this buyer's own price. */
  audience?: "public" | "buyer"
  currency: string
  mrp?: number
  basePrice?: number
  /** price for this buyer at MOQ, after tier/category/contract rules */
  eligiblePrice?: number
  priceSource?: "standard" | "tier" | "buyer_category" | "contract" | "promotion"
  tiers?: { minQty: number; maxQty?: number; unitPrice: number }[]
}

export interface Offer {
  id: ID
  label: string
  type: "percentage" | "fixed_amount" | "quantity_discount" | "buy_x_get_y" | "bulk_order"
  description: string
  endsAt: ISODate
}

export interface ProductVariantOption {
  id: ID
  name: string
  packageSize: string
  sku: string
  price: PriceInfo
  minOrderQty: number
}

export interface MarketplaceProduct {
  id: ID
  slug: string
  name: string
  brandName: string
  genericName: string
  composition: { name: string; strength: string }[]
  manufacturer: string
  supplier: SupplierSummary
  category: { id: ID; slug: string; name: string }
  strength: string
  dosageForm: string
  packageSize: string
  unit: string
  images: FileRef[]
  description?: string
  registrationNumber?: string
  regulatoryClass?: string
  prescriptionClass: "otc" | "prescription" | "controlled" | "narcotic"
  storage: { condition: string; minTempC?: number; maxTempC?: number; notes?: string }
  price: PriceInfo
  minOrderQty: number
  maxOrderQty?: number
  /** Stock is advisory only; backend re-checks on cart/checkout. */
  availability: "in_stock" | "limited" | "out_of_stock" | "made_to_order"
  availableQty?: number
  batchInfo?: { nearestExpiry?: ISODate; minRemainingShelfLifeMonths?: number }
  offers: Offer[]
  deliveryEstimateDays?: { min: number; max: number }
  deliveryOptions: ("standard" | "express" | "cold_chain" | "pickup")[]
  returnPolicy?: string
  documents: FileRef[]
  variants: ProductVariantOption[]
  /** Products with the same key are therapeutically equivalent listings (same generic, strength, form). */
  equivalenceKey: string
  equivalentCount?: number
  purchasable: boolean
  purchaseRestriction?: string
  isFavourite?: boolean
  createdAt: ISODate
}

export interface PriceQuote {
  productId: ID
  variantId?: ID
  quantity: number
  currency: string
  unitBasePrice: number
  unitPrice: number
  priceSource: PriceInfo["priceSource"]
  lineSubtotal: number
  discounts: { label: string; amount: number }[]
  freeQty: number
  taxRate: number
  tax: number
  total: number
  moqMet: boolean
  availableQty?: number
  warnings: string[]
}

export interface ComparisonRow {
  product: MarketplaceProduct
  quote?: PriceQuote
}

/** Marketing banner on the home-page slider (managed in the admin portal). */
export interface HomeBanner { id: ID; title: string; subtitle?: string; ctaLabel?: string; imageUrl?: string; linkUrl?: string }

export interface HomeContent {
  banners?: HomeBanner[]
  stats: { suppliers: number; products: number; buyers: number; districts: number }
  featuredSuppliers: SupplierSummary[]
  featuredProducts: MarketplaceProduct[]
  wholesaleOffers: MarketplaceProduct[]
  bulkOffers: MarketplaceProduct[]
  popularCategories: Category[]
  recentProducts: MarketplaceProduct[]
}

export interface SearchFacets {
  categories: { id: ID; name: string; count: number }[]
  manufacturers: { value: string; count: number }[]
  suppliers: { id: ID; name: string; count: number }[]
  dosageForms: { value: string; count: number }[]
  strengths: { value: string; count: number }[]
  packageSizes: { value: string; count: number }[]
  provinces: { value: string; count: number }[]
  priceRange?: { min: number; max: number }
}

/* ------------------------------- Cart & checkout ------------------------------- */

export interface CartItem {
  id: ID
  product: Pick<MarketplaceProduct, "id" | "slug" | "name" | "strength" | "dosageForm" | "packageSize" | "prescriptionClass"> & { imageUrl?: string }
  variantId?: ID
  variantName?: string
  quantity: number
  minOrderQty: number
  maxOrderQty?: number
  unitPrice: number
  lineSubtotal: number
  discount: number
  freeQty: number
  tax: number
  total: number
  appliedOffers: string[]
  available: boolean
  availableQty?: number
  priceChanged?: { from: number; to: number }
  issues: string[]
}

export interface CartGroup {
  supplier: SupplierSummary
  items: CartItem[]
  subtotal: number
  discount: number
  tax: number
  shipping: number
  total: number
  minOrderValue?: number
  meetsMinimum: boolean
  deliveryEstimateDays?: { min: number; max: number }
}

export interface Totals {
  subtotal: number
  discount: number
  tax: number
  shipping: number
  total: number
}

export interface Cart {
  id: ID
  currency: string
  groups: CartGroup[]
  totals: Totals
  itemCount: number
  validation: { valid: boolean; issues: { itemId?: ID; supplierId?: ID; code: string; message: string }[] }
  updatedAt: ISODate
}

export interface PaymentOption {
  method: "credit" | "bank_transfer" | "gateway" | "cash_on_delivery" | "cheque"
  label: string
  description?: string
  available: boolean
  unavailableReason?: string
  /** Gateways: e.g. "esewa", "khalti", "connectips" */
  providers?: { id: string; name: string }[]
}

export interface CheckoutSession {
  id: ID
  currency: string
  /** Inventory is reserved until this time */
  reservedUntil: ISODate
  branchId: ID
  addressId: ID
  groups: (CartGroup & { shippingOptions: { id: string; label: string; cost: number; days: { min: number; max: number } }[]; selectedShippingId: string; notes?: string })[]
  totals: Totals
  paymentOptions: PaymentOption[]
  credit: { supplierId: ID; supplierName: string; limit: number; used: number; available: number; days: number }[]
  requiresApproval: boolean
  approvalReason?: string
  issues: { code: string; message: string; itemId?: ID }[]
}

export interface CheckoutResult {
  checkoutId: ID
  purchaseOrderNumber: string
  status: "placed" | "pending_approval" | "awaiting_payment" | "cancelled"
  orders: { id: ID; number: string; supplierName: string; total: number; status: string }[]
  payment?: { redirectUrl: string }
  total: number
}

/* ------------------------------- Orders & POs ------------------------------- */

export type OrderStatus =
  | "pending" | "confirmed" | "rejected" | "processing" | "partially_fulfilled" | "packed" | "shipped"
  | "delivered" | "completed" | "cancellation_requested" | "cancelled" | "returned" | "disputed"

export interface ShipmentSummary {
  id: ID
  number: string
  status: "created" | "picked" | "in_transit" | "out_for_delivery" | "delivered" | "failed" | "returned"
  trackingNumber?: string
  trackingUrl?: string
  carrier?: string
  coldChain: boolean
  items: { orderItemId: ID; productName: string; batchNumber: string; expiresAt?: ISODate; quantity: number }[]
  events: { status: string; location?: string; note?: string; createdAt: ISODate }[]
  deliveredAt?: ISODate
  receiptConfirmed: boolean
  currentLocation?: TrackingPoint
  eta?: ISODate
}

export interface TrackingPoint { lat?: number; lng?: number; label?: string; at: ISODate }

export interface ShipmentTracking {
  id: ID
  number: string
  status: ShipmentSummary["status"]
  trackingNumber?: string
  carrier?: string
  order: { id: ID; number: string }
  supplier?: string
  from?: string
  to?: string
  currentLocation?: TrackingPoint
  eta?: ISODate
  route: TrackingPoint[]
  events: { status: string; location?: string; note?: string; createdAt: ISODate }[]
  coldChain: boolean
  lastTemperature?: { tempC: number; withinRange: boolean; recordedAt: ISODate }
  items: { productName: string; batchNumber: string; quantity: number }[]
  deliveredAt?: ISODate
  receiptConfirmed: boolean
  createdAt: ISODate
}

export interface BuyerOrderItem {
  id: ID
  product: { id: ID; slug: string; name: string; imageUrl?: string; strength?: string }
  quantity: number
  freeQty: number
  fulfilledQty: number
  receivedQty: number
  unitPrice: number
  discount: number
  taxRate: number
  tax: number
  total: number
}

export interface BuyerOrder {
  id: ID
  number: string
  checkoutId: ID
  poNumber?: string
  purchaseOrderId?: ID
  supplier: SupplierSummary
  branch: { id: ID; name: string }
  items: BuyerOrderItem[]
  status: OrderStatus
  paymentStatus: "unpaid" | "partially_paid" | "paid" | "refunded" | "credit"
  paymentMethod: string
  subtotal: number
  discount: number
  tax: number
  shipping: number
  total: number
  currency: string
  shippingAddress: Address
  shipments: ShipmentSummary[]
  invoice?: { id: ID; number: string }
  timeline: { id: ID; status: string; note?: string; actor?: { name: string; side: string }; createdAt: ISODate }[]
  actions: { cancel: boolean; return: boolean; dispute: boolean; review: boolean; confirmDelivery: boolean; reorder: boolean }
  reviewId?: ID
  placedAt: ISODate
}

export interface ReturnRequest {
  id: ID
  number: string
  order: { id: ID; number: string }
  supplier: { id: ID; name: string }
  type: "return" | "replacement"
  items: { orderItemId: ID; productName: string; quantity: number; reason: string; batchNumber?: string }[]
  status: "requested" | "approved" | "rejected" | "received" | "refunded" | "replaced"
  attachments: FileRef[]
  createdAt: ISODate
}

export interface Dispute {
  id: ID
  number: string
  order: { id: ID; number: string }
  supplier: { id: ID; name: string }
  subject: string
  description: string
  status: "open" | "under_review" | "resolved" | "escalated" | "closed"
  messages: { id: ID; author: string; side: "buyer" | "seller" | "admin"; message: string; createdAt: ISODate }[]
  resolution?: string
  createdAt: ISODate
}

export type POStatus =
  | "draft" | "pending_approval" | "approved" | "rejected" | "sent" | "accepted"
  | "partially_received" | "received" | "closed" | "cancelled"

export interface PurchaseOrderItem {
  id?: ID
  productId: ID
  productName: string
  supplierId: ID
  supplierName: string
  quantity: number
  unitPrice: number
  taxRate: number
  total: number
  receivedQty?: number
}

export interface PurchaseOrder {
  id: ID
  number: string
  version: number
  branch: { id: ID; name: string }
  source: "manual" | "checkout" | "rfq" | "reorder"
  items: PurchaseOrderItem[]
  suppliers: { id: ID; name: string }[]
  subtotal: number
  tax: number
  total: number
  currency: string
  status: POStatus
  requiredBy?: ISODate
  notes?: string
  requestedBy: { id: ID; name: string }
  approvals: { level: number; approver: { id: ID; name: string }; decision?: "approved" | "rejected"; comment?: string; decidedAt?: ISODate }[]
  pendingWithMe?: boolean
  amendments: { version: number; summary: string; by: string; createdAt: ISODate }[]
  orders: { id: ID; number: string; supplierName: string; status: string }[]
  goodsReceipts: { id: ID; number: string; receivedAt: ISODate }[]
  invoiceMatch?: { status: "pending" | "matched" | "mismatch"; discrepancies: { productName: string; field: "quantity" | "price" | "tax"; expected: number; actual: number }[] }
  createdAt: ISODate
}

export interface GoodsReceipt {
  id: ID
  number: string
  purchaseOrder?: { id: ID; number: string }
  order: { id: ID; number: string }
  shipment?: { id: ID; number: string }
  branch: { id: ID; name: string }
  supplier: { id: ID; name: string }
  items: { orderItemId: ID; productName: string; orderedQty: number; receivedQty: number; acceptedQty: number; rejectedQty: number; batchNumber: string; expiresAt: ISODate; rejectionReason?: string }[]
  receivedBy: { id: ID; name: string }
  receivedAt: ISODate
  addedToInventory: boolean
  notes?: string
}

/* ------------------------------- RFQ ------------------------------- */

export interface RFQ {
  id: ID
  number: string
  title: string
  branch: { id: ID; name: string }
  items: { id: ID; productId?: ID; productName: string; genericName?: string; strength?: string; dosageForm?: string; quantity: number; unit: string; notes?: string }[]
  deliveryLocation: string
  requiredBy?: ISODate
  expiresAt: ISODate
  deliveryRequirements?: string
  paymentTermsPreferred?: string
  invitedSuppliers: { id: ID; name: string; responded: boolean }[]
  openToAllVerified: boolean
  status: "draft" | "open" | "quoted" | "negotiating" | "accepted" | "closed" | "cancelled" | "expired" | "converted"
  quotationCount: number
  attachments: FileRef[]
  acceptedQuotationId?: ID
  purchaseOrderId?: ID
  createdAt: ISODate
}

export interface Quotation {
  id: ID
  rfqId: ID
  supplier: SupplierSummary
  version: number
  items: { rfqItemId: ID; productId: ID; productName: string; unitPrice: number; quantity: number; minQty: number; taxRate: number; leadTimeDays: number; notes?: string }[]
  validUntil: ISODate
  deliveryDays: number
  paymentTerms: string
  commercialTerms?: string
  subtotal: number
  tax: number
  total: number
  status: "submitted" | "countered" | "accepted" | "rejected" | "expired" | "withdrawn"
  createdAt: ISODate
}

export interface NegotiationMessage {
  id: ID
  side: "buyer" | "seller"
  author: { id: ID; name: string }
  supplierId: ID
  message: string
  counterOffer?: { rfqItemId: ID; unitPrice: number }[]
  createdAt: ISODate
}

/* ------------------------------- Buyer inventory ------------------------------- */

export interface InventoryItem {
  id: ID
  product: { id?: ID; name: string; genericName?: string; strength?: string }
  branch: { id: ID; name: string }
  batchNumber: string
  expiresAt: ISODate
  quantity: number
  unit: string
  unitCost?: number
  reorderLevel?: number
  supplier?: { id: ID; name: string }
  source: "marketplace" | "manual"
  status: "ok" | "low_stock" | "near_expiry" | "expired" | "out_of_stock"
  daysToExpiry: number
}

export interface InventoryMovement {
  id: ID
  type: "goods_receipt" | "dispense" | "adjustment_in" | "adjustment_out" | "transfer_in" | "transfer_out" | "expired_writeoff" | "damaged" | "return_to_supplier"
  item: { id: ID; productName: string; batchNumber: string }
  branch: { id: ID; name: string }
  quantity: number
  balanceAfter: number
  reference?: string
  reason?: string
  performedBy: { id: ID; name: string }
  createdAt: ISODate
}

export interface ReorderSuggestion {
  id: ID
  product: { id: ID; slug: string; name: string; genericName: string; strength: string; imageUrl?: string }
  branch: { id: ID; name: string }
  timesPurchased: number
  lastPurchasedAt: ISODate
  avgIntervalDays: number
  estimatedReorderDate: ISODate
  suggestedQty: number
  currentStock?: number
  lastUnitPrice: number
  lastSupplier: { id: ID; name: string }
  bestOffer?: { productId: ID; productSlug: string; supplier: SupplierSummary; unitPrice: number; offerLabel?: string }
  offersCount: number
  confidence: "low" | "medium" | "high"
  dismissed?: boolean
}

/* ------------------------------- Finance ------------------------------- */

export interface Invoice {
  id: ID
  number: string
  order: { id: ID; number: string }
  supplier: { id: ID; name: string }
  subtotal: number
  discount: number
  tax: number
  total: number
  paid: number
  balance: number
  issuedAt: ISODate
  dueAt: ISODate
  status: "issued" | "partially_paid" | "paid" | "overdue" | "void"
  matchStatus?: "pending" | "matched" | "mismatch"
  shipping?: number
  credited?: number
  emailedAt?: ISODate
  lines?: { description: string; batchNumbers: string[]; quantity: number; freeQty: number; unitPrice: number; discount: number; taxRate: number; tax: number; total: number }[]
}

export interface Payment {
  id: ID
  reference: string
  invoice?: { id: ID; number: string }
  supplier: { id: ID; name: string }
  amount: number
  method: string
  status: "pending" | "completed" | "failed" | "refunded"
  paidAt: ISODate
}

export interface CreditNote {
  id: ID
  number: string
  invoice: { id: ID; number: string }
  supplier: { id: ID; name: string }
  amount: number
  reason: string
  status: "issued" | "applied" | "void"
  issuedAt: ISODate
}

export interface Refund {
  id: ID
  reference: string
  order: { id: ID; number: string }
  supplier: { id: ID; name: string }
  amount: number
  reason: string
  status: "requested" | "processing" | "completed" | "rejected"
  createdAt: ISODate
}

export interface CreditAccount {
  id: ID
  supplier: SupplierSummary
  limit: number
  used: number
  available: number
  creditDays: number
  status: "requested" | "approved" | "suspended" | "rejected"
  overdueAmount: number
  nextDueAt?: ISODate
}

/* ------------------------------- Reviews ------------------------------- */

export interface SupplierReview {
  id: ID
  supplier: { id: ID; name: string }
  order: { id: ID; number: string }
  ratings: { overall: number; delivery: number; packaging: number; communication: number; accuracy: number }
  comment?: string
  status: "pending_moderation" | "published" | "rejected" | "disputed"
  moderationNote?: string
  supplierResponse?: string
  verifiedPurchase: true
  createdAt: ISODate
}

/* ------------------------------- Communication ------------------------------- */

export interface Conversation {
  id: ID
  type: "supplier" | "order" | "rfq" | "support"
  subject: string
  participant: { id: ID; name: string; avatarUrl?: string }
  reference?: { type: "order" | "rfq"; id: ID; number: string }
  lastMessage?: { text: string; createdAt: ISODate }
  unreadCount: number
  updatedAt: ISODate
}

export interface ChatMessage {
  id: ID
  conversationId: ID
  sender: { id: ID; name: string; side: "buyer" | "seller" | "admin" }
  text: string
  attachments: FileRef[]
  readAt?: ISODate
  createdAt: ISODate
  pending?: boolean
}

export interface AppNotification {
  id: ID
  type: string
  title: string
  body: string
  link?: string
  read: boolean
  createdAt: ISODate
}

export interface SupportTicket {
  id: ID
  number: string
  subject: string
  category: "account" | "orders" | "payments" | "products" | "technical" | "compliance" | "other"
  priority: "low" | "medium" | "high" | "urgent"
  status: "open" | "in_progress" | "awaiting_reply" | "resolved" | "closed"
  messages: { id: ID; author: { name: string; side: "buyer" | "admin" }; text: string; attachments: FileRef[]; createdAt: ISODate }[]
  createdAt: ISODate
}

export interface NotificationPreferences {
  channels: Record<string, { inApp: boolean; email: boolean; sms: boolean }>
}
