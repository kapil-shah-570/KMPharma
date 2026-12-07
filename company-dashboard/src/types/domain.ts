import type { ID, ISODate } from "./api"

/* ---------------------------------- Org & users ---------------------------------- */

export type OrgStatus = "pending" | "verified" | "rejected" | "suspended" | "expired"
export type OrgType = "manufacturer" | "pharmaceutical_company" | "authorized_distributor"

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

export interface LicenseDocument {
  id: ID
  type: "manufacturing_license" | "distribution_license" | "product_registration" | "gmp_certificate" | "other_certificate"
  number: string
  issuedBy?: string
  issuedAt?: ISODate
  expiresAt?: ISODate
  file: FileRef
  status: "pending" | "verified" | "rejected" | "expired"
  rejectionReason?: string
}

export interface Organization {
  id: ID
  legalName: string
  type: OrgType
  registrationNumber: string
  panVatNumber: string
  address: Address
  officialEmail: string
  phone: string
  website?: string
  logo?: FileRef
  contactPerson: { name: string; designation: string; email: string; phone: string }
  status: OrgStatus
  statusReason?: string
  licenses: LicenseDocument[]
  currency: string
  createdAt: ISODate
}

export type Role =
  | "owner"
  | "sales_manager"
  | "product_manager"
  | "inventory_manager"
  | "warehouse_manager"
  | "finance_manager"
  | "order_manager"
  | "customer_support"

export interface User {
  id: ID
  name: string
  email: string
  phone?: string
  avatarUrl?: string
  role: Role
  permissions: string[]
  emailVerified: boolean
  phoneVerified: boolean
  twoFactorEnabled: boolean
  /** Google is connected as a sign-in method. */
  googleLinked?: boolean
  status: "active" | "invited" | "disabled"
  lastLoginAt?: ISODate
}

export interface Employee extends User {
  invitedAt?: ISODate
  warehouseIds?: ID[]
}

export interface Session {
  id: ID
  device: string
  ip: string
  location?: string
  current: boolean
  lastActiveAt: ISODate
  createdAt: ISODate
}

/* ---------------------------------- Catalog ---------------------------------- */

export type ProductStatus = "draft" | "pending_approval" | "active" | "inactive" | "rejected" | "discontinued"
export type PrescriptionClass = "otc" | "prescription" | "controlled" | "narcotic"

export interface TaxConfig {
  taxable: boolean
  rate: number // percent
  hsCode?: string
  inclusive: boolean
}

export interface ProductVariant {
  id?: ID
  name: string
  sku: string
  gtin?: string
  packageSize: string
  strength?: string
  mrp?: number
  wholesalePrice: number
  minOrderQty: number
  maxOrderQty?: number
  status: "active" | "inactive"
}

export interface Product {
  id: ID
  name: string
  brandName: string
  genericName: string
  manufacturer: string
  description?: string
  category: { id: ID; name: string }
  activeIngredients: { name: string; strength: string }[]
  strength: string
  dosageForm: string
  packageSize: string
  unit: string
  sku: string
  gtin?: string
  images: FileRef[]
  registrationNumber?: string
  regulatoryClass?: string
  storage: { condition: "room_temperature" | "cool" | "refrigerated" | "frozen"; minTempC?: number; maxTempC?: number; notes?: string }
  prescriptionClass: PrescriptionClass
  mrp?: number
  wholesalePrice: number
  tax: TaxConfig
  minOrderQty: number
  maxOrderQty?: number
  availability: "in_stock" | "out_of_stock" | "made_to_order" | "discontinued"
  status: ProductStatus
  rejectionReason?: string
  variants: ProductVariant[]
  availableStock?: number
  createdAt: ISODate
  updatedAt: ISODate
}

export interface Category {
  id: ID
  name: string
  parentId?: ID
}

/* ---------------------------------- Pricing ---------------------------------- */

export type BuyerCategory = "pharmacy" | "hospital" | "clinic" | "distributor" | "wholesaler"

export interface PriceRule {
  id: ID
  name: string
  type: "standard" | "quantity_tier" | "buyer_category" | "contract" | "negotiated"
  product: { id: ID; name: string; sku: string }
  variantId?: ID
  buyerCategory?: BuyerCategory
  customer?: { id: ID; name: string }
  contractId?: ID
  tiers: { minQty: number; maxQty?: number; unitPrice: number }[]
  minOrderQty?: number
  maxOrderQty?: number
  effectiveFrom: ISODate
  effectiveTo?: ISODate
  status: "scheduled" | "active" | "expired" | "inactive"
  priority: number
  createdAt: ISODate
}

export interface PriceHistoryEntry {
  id: ID
  product: { id: ID; name: string }
  ruleId?: ID
  previousPrice: number
  newPrice: number
  changedBy: { id: ID; name: string }
  reason?: string
  effectiveFrom: ISODate
  createdAt: ISODate
}

/* ---------------------------------- Promotions ---------------------------------- */

export type PromotionType = "percentage" | "fixed_amount" | "quantity_discount" | "buy_x_get_y" | "bulk_order"
export type PromotionCampaign = "general" | "festival" | "seasonal" | "new_product" | "customer_specific" | "contractual"

export interface Promotion {
  id: ID
  name: string
  code?: string
  type: PromotionType
  campaign: PromotionCampaign
  value?: number // % or amount
  minQty?: number
  buyQty?: number
  getQty?: number
  freeProductId?: ID
  minOrderValue?: number
  maxDiscount?: number
  productIds: ID[]
  products?: { id: ID; name: string }[]
  buyerCategories?: BuyerCategory[]
  customerIds?: ID[]
  startsAt: ISODate
  endsAt: ISODate
  usageLimit?: number
  usedCount: number
  status: "draft" | "pending_approval" | "scheduled" | "active" | "paused" | "expired" | "rejected"
  rejectionReason?: string
  createdAt: ISODate
}

export interface DiscountPreview {
  lines: { productId: ID; name: string; qty: number; unitPrice: number; discount: number; freeQty: number; tax: number; total: number }[]
  subtotal: number
  discount: number
  tax: number
  total: number
  warnings: string[]
}

/* ---------------------------------- Inventory ---------------------------------- */

export interface Warehouse {
  id: ID
  name: string
  code: string
  address: Address
  coldChain: boolean
  managerId?: ID
  manager?: { id: ID; name: string }
  status: "active" | "inactive"
}

export type BatchStatus = "available" | "quarantined" | "recalled" | "expired" | "damaged"

export interface Batch {
  id: ID
  product: { id: ID; name: string; sku: string }
  variantId?: ID
  warehouse: { id: ID; name: string }
  batchNumber: string
  manufacturedAt: ISODate
  expiresAt: ISODate
  quantity: number
  reserved: number
  available: number
  damaged: number
  quarantined: number
  returned: number
  costPrice?: number
  status: BatchStatus
  daysToExpiry: number
}

export type StockMovementType =
  | "receipt"
  | "sale_allocation"
  | "reservation"
  | "reservation_release"
  | "adjustment"
  | "transfer_out"
  | "transfer_in"
  | "damage"
  | "quarantine"
  | "release_quarantine"
  | "return"
  | "recall"
  | "expiry_writeoff"

export interface StockMovement {
  id: ID
  type: StockMovementType
  batch: { id: ID; batchNumber: string }
  product: { id: ID; name: string }
  warehouse: { id: ID; name: string }
  quantity: number
  balanceAfter: number
  reference?: { type: string; id: ID; number?: string }
  reason?: string
  performedBy: { id: ID; name: string }
  createdAt: ISODate
}

export interface StockTransfer {
  id: ID
  number: string
  fromWarehouse: { id: ID; name: string }
  toWarehouse: { id: ID; name: string }
  items: { batchId: ID; batchNumber: string; productName: string; quantity: number }[]
  status: "draft" | "in_transit" | "received" | "cancelled"
  notes?: string
  createdAt: ISODate
}

export interface Recall {
  id: ID
  number: string
  product: { id: ID; name: string }
  batchNumbers: string[]
  reason: string
  severity: "class_i" | "class_ii" | "class_iii"
  status: "initiated" | "in_progress" | "completed"
  affectedOrders: number
  recoveredQty: number
  totalQty: number
  initiatedAt: ISODate
}

export interface InventoryAlert {
  id: ID
  type: "low_stock" | "near_expiry" | "expired"
  product: { id: ID; name: string; sku: string }
  batch?: { id: ID; batchNumber: string; expiresAt: ISODate }
  warehouse?: { id: ID; name: string }
  currentQty: number
  threshold?: number
  daysToExpiry?: number
  createdAt: ISODate
}

/* ---------------------------------- Orders ---------------------------------- */

export type OrderStatus =
  | "pending"
  | "confirmed"
  | "rejected"
  | "processing"
  | "partially_fulfilled"
  | "packed"
  | "shipped"
  | "delivered"
  | "completed"
  | "cancellation_requested"
  | "cancelled"
  | "returned"
  | "disputed"

export interface BuyerSummary {
  id: ID
  name: string
  type: BuyerCategory
  email?: string
  phone?: string
  licenseNumber?: string
  address?: Address
}

export interface OrderItem {
  id: ID
  product: { id: ID; name: string; sku: string; image?: string }
  variantId?: ID
  quantity: number
  fulfilledQty: number
  freeQty: number
  unitPrice: number // snapshot at order time
  discount: number
  taxRate: number
  tax: number
  total: number
  allocations: { batchId: ID; batchNumber: string; expiresAt: ISODate; quantity: number; warehouseName: string }[]
}

export interface OrderTimelineEvent {
  id: ID
  status: string
  note?: string
  actor?: { id: ID; name: string; side: "buyer" | "seller" | "admin" | "system" }
  createdAt: ISODate
}

export interface Order {
  id: ID
  number: string
  buyer: BuyerSummary
  items: OrderItem[]
  status: OrderStatus
  paymentStatus: "unpaid" | "partially_paid" | "paid" | "refunded" | "credit"
  paymentMethod?: string
  subtotal: number
  discount: number
  tax: number
  shipping: number
  total: number
  currency: string
  shippingAddress: Address
  invoice?: { id: ID; number: string }
  shipments: { id: ID; number: string; status: string }[]
  rfqId?: ID
  contractId?: ID
  notes?: string
  rejectionReason?: string
  cancellationReason?: string
  timeline: OrderTimelineEvent[]
  placedAt: ISODate
}

export interface ReturnRequest {
  id: ID
  number: string
  order: { id: ID; number: string }
  buyer: { id: ID; name: string }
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
  buyer: { id: ID; name: string }
  subject: string
  description: string
  status: "open" | "under_review" | "resolved" | "escalated" | "closed"
  resolution?: string
  createdAt: ISODate
}

/* ---------------------------------- RFQ ---------------------------------- */

export interface RFQ {
  id: ID
  number: string
  buyer: BuyerSummary
  title: string
  items: { id: ID; productId?: ID; productName: string; genericName?: string; strength?: string; quantity: number; unit: string; notes?: string }[]
  deliveryLocation: string
  requiredBy?: ISODate
  expiresAt: ISODate
  status: "open" | "quoted" | "negotiating" | "accepted" | "rejected" | "expired" | "converted"
  attachments: FileRef[]
  myQuotation?: Quotation
  createdAt: ISODate
}

export interface Quotation {
  id: ID
  number: string
  rfqId: ID
  version: number
  items: { rfqItemId: ID; productId: ID; unitPrice: number; quantity: number; minQty: number; taxRate: number; leadTimeDays: number; notes?: string }[]
  validUntil: ISODate
  deliveryDays: number
  paymentTerms: string
  commercialTerms?: string
  total: number
  status: "submitted" | "countered" | "accepted" | "rejected" | "expired" | "withdrawn"
  createdAt: ISODate
}

export interface NegotiationMessage {
  id: ID
  side: "buyer" | "seller"
  author: { id: ID; name: string }
  message: string
  quotationVersion?: number
  createdAt: ISODate
}

/* ---------------------------------- Customers & contracts ---------------------------------- */

export interface Customer {
  id: ID
  name: string
  type: BuyerCategory
  verified: boolean
  licenseNumber?: string
  email?: string
  phone?: string
  address?: Address
  totalOrders: number
  totalSpend: number
  lastOrderAt?: ISODate
  outstandingBalance: number
  creditLimit?: number
  creditDays?: number
  creditStatus?: "none" | "requested" | "approved" | "suspended"
  priceListIds?: ID[]
}

export interface Contract {
  id: ID
  number: string
  title: string
  customer: { id: ID; name: string }
  items: { productId: ID; productName: string; unitPrice: number; minQty?: number }[]
  minimumCommitment?: { type: "value" | "quantity"; amount: number }
  startsAt: ISODate
  endsAt: ISODate
  autoRenew: boolean
  renewalReminderDays: number
  paymentTerms?: string
  attachments: FileRef[]
  status: "draft" | "pending_buyer" | "active" | "expired" | "terminated"
  fulfilment?: { orderedValue: number; orderedQty: number; progressPct: number }
  createdAt: ISODate
}

/* ---------------------------------- Finance ---------------------------------- */

export interface Invoice {
  id: ID
  number: string
  order: { id: ID; number: string }
  buyer: { id: ID; name: string }
  subtotal: number
  discount: number
  tax: number
  total: number
  paid: number
  balance: number
  issuedAt: ISODate
  dueAt: ISODate
  status: "draft" | "issued" | "partially_paid" | "paid" | "overdue" | "void"
}

export interface CreditNote {
  id: ID
  number: string
  invoice: { id: ID; number: string }
  buyer: { id: ID; name: string }
  amount: number
  reason: string
  status: "issued" | "applied" | "void"
  issuedAt: ISODate
}

export interface Payment {
  id: ID
  reference: string
  invoice?: { id: ID; number: string }
  buyer: { id: ID; name: string }
  amount: number
  method: "bank_transfer" | "card" | "wallet" | "cheque" | "cash" | "gateway"
  status: "pending" | "completed" | "failed" | "refunded"
  receivedAt: ISODate
}

export interface Refund {
  id: ID
  reference: string
  order: { id: ID; number: string }
  buyer: { id: ID; name: string }
  amount: number
  reason: string
  status: "requested" | "processing" | "completed" | "rejected"
  createdAt: ISODate
}

export interface Settlement {
  id: ID
  number: string
  periodStart: ISODate
  periodEnd: ISODate
  grossSales: number
  commission: number
  fees: number
  tax: number
  refunds: number
  netPayout: number
  status: "pending" | "processing" | "paid" | "on_hold"
  paidAt?: ISODate
}

/* ---------------------------------- Logistics ---------------------------------- */

export interface TrackingPoint { lat?: number; lng?: number; label?: string; at: ISODate }

export interface Shipment {
  id: ID
  number: string
  currentLocation?: TrackingPoint
  eta?: ISODate
  route?: TrackingPoint[]
  order: { id: ID; number: string }
  buyer: { id: ID; name: string }
  warehouse: { id: ID; name: string }
  deliveryPartner?: { id: ID; name: string }
  trackingNumber?: string
  items: { orderItemId: ID; productName: string; batchNumber: string; quantity: number }[]
  coldChain: boolean
  status: "created" | "picked" | "in_transit" | "out_for_delivery" | "delivered" | "failed" | "returned"
  temperatureLogs: { recordedAt: ISODate; tempC: number; withinRange: boolean }[]
  proofOfDelivery?: { receivedBy: string; signature?: FileRef; photo?: FileRef; deliveredAt: ISODate }
  documents: FileRef[]
  events: { status: string; location?: string; note?: string; createdAt: ISODate }[]
  createdAt: ISODate
}

export interface DeliveryPartner {
  id: ID
  name: string
  contactName?: string
  phone: string
  email?: string
  coldChainCapable: boolean
  trackingUrlTemplate?: string
  status: "active" | "inactive"
}

/* ---------------------------------- Communication ---------------------------------- */

export interface Conversation {
  id: ID
  type: "buyer" | "order" | "rfq" | "support"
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
  /** client-only optimistic marker */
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
  messages: { id: ID; author: { name: string; side: "company" | "admin" }; text: string; attachments: FileRef[]; createdAt: ISODate }[]
  createdAt: ISODate
}

/* ---------------------------------- Settings ---------------------------------- */

export interface Branch {
  id: ID
  name: string
  address: Address
  phone?: string
  email?: string
  isHeadOffice: boolean
}

export interface PayoutAccount {
  bankName: string
  accountName: string
  accountNumberMasked: string
  branch: string
  swiftCode?: string
  verified: boolean
}

export interface NotificationPreferences {
  channels: Record<string, { inApp: boolean; email: boolean; sms: boolean }>
}

export interface ApiKey {
  id: ID
  name: string
  prefix: string
  scopes: string[]
  lastUsedAt?: ISODate
  createdAt: ISODate
  expiresAt?: ISODate
}

export interface Webhook {
  id: ID
  url: string
  events: string[]
  active: boolean
  createdAt: ISODate
}
