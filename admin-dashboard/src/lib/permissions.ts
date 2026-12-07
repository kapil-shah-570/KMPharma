import type { AdminRole } from "@/types/domain"

/** Admin permission strings (backend authoritative). Format: <module>:<action>. */
export const PERMISSIONS = {
  dashboard: "dashboard:read",
  companiesRead: "companies:read",
  companiesVerify: "companies:verify",
  companiesSuspend: "companies:suspend",
  buyersRead: "buyers:read",
  buyersVerify: "buyers:verify",
  buyersSuspend: "buyers:suspend",
  buyersLimits: "buyers:limits",
  productsRead: "products:read",
  productsModerate: "products:moderate",
  catalogManage: "catalog:manage",
  complianceRead: "compliance:read",
  complianceManage: "compliance:manage",
  complianceRules: "compliance:rules",
  documentsView: "documents:view",
  ordersRead: "orders:read",
  ordersIntervene: "orders:intervene",
  disputesRead: "disputes:read",
  disputesResolve: "disputes:resolve",
  financeRead: "finance:read",
  financeManage: "finance:manage",
  settlementsApprove: "settlements:approve",
  commissionsManage: "commissions:manage",
  subscriptionsManage: "subscriptions:manage",
  promotionsManage: "promotions:manage",
  logisticsRead: "logistics:read",
  logisticsManage: "logistics:manage",
  recallsManage: "recalls:manage",
  supportRead: "support:read",
  supportManage: "support:manage",
  communicationsManage: "communications:manage",
  reportsRead: "reports:read",
  adminsManage: "admins:manage",
  auditRead: "audit:read",
  settingsManage: "settings:manage",
} as const

export type Permission = (typeof PERMISSIONS)[keyof typeof PERMISSIONS]
export const ALL_PERMISSIONS = Object.values(PERMISSIONS) as Permission[]

export const PERMISSION_GROUPS: { label: string; items: { key: Permission; label: string }[] }[] = [
  { label: "Sellers & buyers", items: [
    { key: "companies:read", label: "View companies" }, { key: "companies:verify", label: "Verify / reject companies" }, { key: "companies:suspend", label: "Suspend / reactivate companies" },
    { key: "buyers:read", label: "View buyers" }, { key: "buyers:verify", label: "Verify / reject buyers" }, { key: "buyers:suspend", label: "Suspend / reactivate buyers" }, { key: "buyers:limits", label: "Set buyer permissions & limits" },
  ] },
  { label: "Catalogue & compliance", items: [
    { key: "products:read", label: "View products" }, { key: "products:moderate", label: "Approve / reject / suspend products" }, { key: "catalog:manage", label: "Manage categories & master data" },
    { key: "compliance:read", label: "View compliance" }, { key: "compliance:manage", label: "Review licenses & suspicious transactions" }, { key: "compliance:rules", label: "Edit regulatory rules" },
    { key: "documents:view", label: "View regulatory documents" }, { key: "recalls:manage", label: "Manage recalls" },
  ] },
  { label: "Operations", items: [
    { key: "orders:read", label: "View orders" }, { key: "orders:intervene", label: "Intervene in orders" },
    { key: "disputes:read", label: "View disputes" }, { key: "disputes:resolve", label: "Resolve disputes" },
    { key: "logistics:read", label: "View logistics" }, { key: "logistics:manage", label: "Manage logistics" },
    { key: "support:read", label: "View tickets" }, { key: "support:manage", label: "Handle tickets" }, { key: "communications:manage", label: "Announcements & templates" },
  ] },
  { label: "Finance", items: [
    { key: "finance:read", label: "View finance" }, { key: "finance:manage", label: "Refunds, reconciliation & adjustments" }, { key: "settlements:approve", label: "Approve settlements & payouts" },
    { key: "commissions:manage", label: "Commission rules" }, { key: "subscriptions:manage", label: "Plans & subscriptions" }, { key: "promotions:manage", label: "Promotions & placements" }, { key: "reports:read", label: "Financial reports" },
  ] },
  { label: "Administration", items: [
    { key: "dashboard:read", label: "Global dashboard" }, { key: "admins:manage", label: "Manage administrators" }, { key: "audit:read", label: "Audit logs" }, { key: "settings:manage", label: "Global settings" },
  ] },
]

export const ROLE_LABELS: Record<AdminRole, string> = {
  super_admin: "Super Admin",
  platform_admin: "Platform Administrator",
  compliance_admin: "Compliance Administrator",
  seller_verification: "Seller Verification Officer",
  buyer_verification: "Buyer Verification Officer",
  product_admin: "Product Administrator",
  finance_admin: "Finance Administrator",
  support_admin: "Support Administrator",
  logistics_admin: "Logistics Administrator",
}

export const BUYER_TYPE_LABELS: Record<string, string> = {
  retail_pharmacy: "Retail pharmacy", medical_store: "Medical store", hospital: "Hospital", clinic: "Clinic", nursing_home: "Nursing home",
  wholesaler: "Wholesale dealer", distributor: "Distributor", diagnostic_center: "Diagnostic center", healthcare_institution: "Healthcare institution",
}
