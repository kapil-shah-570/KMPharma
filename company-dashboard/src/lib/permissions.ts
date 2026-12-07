import type { Role } from "@/types/domain"

/**
 * Permission strings mirror the backend. The backend is the source of truth and returns
 * the effective list on /auth/me; the UI only uses them to hide/disable controls.
 */
export const PERMISSIONS = {
  dashboardView: "dashboard:read",
  productsRead: "products:read",
  productsWrite: "products:write",
  pricingRead: "pricing:read",
  pricingWrite: "pricing:write",
  promotionsRead: "promotions:read",
  promotionsWrite: "promotions:write",
  inventoryRead: "inventory:read",
  inventoryWrite: "inventory:write",
  ordersRead: "orders:read",
  ordersWrite: "orders:write",
  rfqRead: "rfq:read",
  rfqWrite: "rfq:write",
  customersRead: "customers:read",
  customersWrite: "customers:write",
  contractsRead: "contracts:read",
  contractsWrite: "contracts:write",
  financeRead: "finance:read",
  financeWrite: "finance:write",
  logisticsRead: "logistics:read",
  logisticsWrite: "logistics:write",
  employeesManage: "employees:manage",
  messagesUse: "messages:use",
  reportsRead: "reports:read",
  settingsManage: "settings:manage",
  supportUse: "support:use",
} as const

export type Permission = (typeof PERMISSIONS)[keyof typeof PERMISSIONS]

export const ALL_PERMISSIONS = Object.values(PERMISSIONS) as Permission[]

export const PERMISSION_GROUPS: { label: string; items: { key: Permission; label: string }[] }[] = [
  { label: "Catalog", items: [
    { key: "products:read", label: "View products" },
    { key: "products:write", label: "Manage products" },
    { key: "pricing:read", label: "View pricing" },
    { key: "pricing:write", label: "Manage pricing" },
    { key: "promotions:read", label: "View promotions" },
    { key: "promotions:write", label: "Manage promotions" },
  ] },
  { label: "Inventory & logistics", items: [
    { key: "inventory:read", label: "View inventory" },
    { key: "inventory:write", label: "Manage inventory" },
    { key: "logistics:read", label: "View shipments" },
    { key: "logistics:write", label: "Manage shipments" },
  ] },
  { label: "Sales", items: [
    { key: "orders:read", label: "View orders" },
    { key: "orders:write", label: "Process orders" },
    { key: "rfq:read", label: "View RFQs" },
    { key: "rfq:write", label: "Submit quotations" },
    { key: "customers:read", label: "View customers" },
    { key: "customers:write", label: "Manage customers" },
    { key: "contracts:read", label: "View contracts" },
    { key: "contracts:write", label: "Manage contracts" },
  ] },
  { label: "Finance", items: [
    { key: "finance:read", label: "View finance" },
    { key: "finance:write", label: "Manage finance" },
    { key: "reports:read", label: "View reports" },
  ] },
  { label: "Administration", items: [
    { key: "dashboard:read", label: "View dashboard" },
    { key: "employees:manage", label: "Manage employees" },
    { key: "settings:manage", label: "Manage settings" },
    { key: "messages:use", label: "Use messaging" },
    { key: "support:use", label: "Raise support tickets" },
  ] },
]

export const ROLE_LABELS: Record<Role, string> = {
  owner: "Owner",
  sales_manager: "Sales manager",
  product_manager: "Product manager",
  inventory_manager: "Inventory manager",
  warehouse_manager: "Warehouse manager",
  finance_manager: "Finance manager",
  order_manager: "Order manager",
  customer_support: "Customer support",
}

/** Default permission presets shown when inviting; the backend stores the final list. */
export const ROLE_PRESETS: Record<Role, Permission[]> = {
  owner: ALL_PERMISSIONS,
  sales_manager: ["dashboard:read", "products:read", "pricing:read", "pricing:write", "promotions:read", "promotions:write", "orders:read", "rfq:read", "rfq:write", "customers:read", "customers:write", "contracts:read", "contracts:write", "messages:use", "reports:read", "support:use"],
  product_manager: ["dashboard:read", "products:read", "products:write", "pricing:read", "promotions:read", "inventory:read", "messages:use", "support:use"],
  inventory_manager: ["dashboard:read", "products:read", "inventory:read", "inventory:write", "logistics:read", "reports:read", "support:use"],
  warehouse_manager: ["dashboard:read", "inventory:read", "inventory:write", "orders:read", "logistics:read", "logistics:write", "support:use"],
  finance_manager: ["dashboard:read", "orders:read", "customers:read", "finance:read", "finance:write", "reports:read", "support:use"],
  order_manager: ["dashboard:read", "products:read", "inventory:read", "orders:read", "orders:write", "logistics:read", "logistics:write", "customers:read", "messages:use", "support:use"],
  customer_support: ["dashboard:read", "orders:read", "customers:read", "rfq:read", "messages:use", "support:use"],
}
