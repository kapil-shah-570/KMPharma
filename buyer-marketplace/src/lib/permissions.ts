import type { BuyerRole } from "@/types/domain"

/** Mirrors backend permission strings. The backend is authoritative. */
export const PERMISSIONS = {
  dashboardView: "dashboard:read",
  purchase: "purchase:create",
  ordersRead: "orders:read",
  ordersManage: "orders:manage",
  poRead: "po:read",
  poCreate: "po:create",
  poApprove: "po:approve",
  grnCreate: "grn:create",
  rfqRead: "rfq:read",
  rfqManage: "rfq:manage",
  inventoryRead: "inventory:read",
  inventoryWrite: "inventory:write",
  financeRead: "finance:read",
  financeWrite: "finance:write",
  suppliersManage: "suppliers:manage",
  messagesUse: "messages:use",
  reviewsWrite: "reviews:write",
  reportsRead: "reports:read",
  orgManage: "org:manage",
  employeesManage: "employees:manage",
  supportUse: "support:use",
} as const

export type Permission = (typeof PERMISSIONS)[keyof typeof PERMISSIONS]
export const ALL_PERMISSIONS = Object.values(PERMISSIONS) as Permission[]

export const PERMISSION_GROUPS: { label: string; items: { key: Permission; label: string }[] }[] = [
  { label: "Purchasing", items: [
    { key: "purchase:create", label: "Add to cart & checkout" },
    { key: "orders:read", label: "View orders" },
    { key: "orders:manage", label: "Cancel, return & dispute orders" },
    { key: "po:read", label: "View purchase orders" },
    { key: "po:create", label: "Create & amend purchase orders" },
    { key: "po:approve", label: "Approve purchase orders" },
    { key: "grn:create", label: "Record goods received" },
    { key: "rfq:read", label: "View RFQs" },
    { key: "rfq:manage", label: "Create RFQs & negotiate" },
  ] },
  { label: "Inventory", items: [
    { key: "inventory:read", label: "View inventory" },
    { key: "inventory:write", label: "Adjust inventory" },
  ] },
  { label: "Finance", items: [
    { key: "finance:read", label: "View invoices & payments" },
    { key: "finance:write", label: "Make payments" },
    { key: "reports:read", label: "View reports" },
  ] },
  { label: "Organization", items: [
    { key: "dashboard:read", label: "View dashboard" },
    { key: "suppliers:manage", label: "Manage preferred suppliers" },
    { key: "messages:use", label: "Message suppliers" },
    { key: "reviews:write", label: "Write supplier reviews" },
    { key: "org:manage", label: "Manage organization & branches" },
    { key: "employees:manage", label: "Manage employees & approvals" },
    { key: "support:use", label: "Raise support tickets" },
  ] },
]

export const ROLE_LABELS: Record<BuyerRole, string> = {
  owner: "Owner",
  purchase_manager: "Purchase manager",
  purchaser: "Purchaser",
  approver: "Approver",
  branch_manager: "Branch manager",
  inventory_manager: "Inventory manager",
  finance_manager: "Finance manager",
  pharmacist: "Pharmacist",
  viewer: "Viewer",
}

export const ROLE_PRESETS: Record<BuyerRole, Permission[]> = {
  owner: ALL_PERMISSIONS,
  purchase_manager: ["dashboard:read", "purchase:create", "orders:read", "orders:manage", "po:read", "po:create", "po:approve", "grn:create", "rfq:read", "rfq:manage", "suppliers:manage", "messages:use", "reviews:write", "reports:read", "support:use", "inventory:read"],
  purchaser: ["dashboard:read", "purchase:create", "orders:read", "po:read", "po:create", "rfq:read", "rfq:manage", "messages:use", "support:use"],
  approver: ["dashboard:read", "orders:read", "po:read", "po:approve", "rfq:read", "finance:read", "reports:read"],
  branch_manager: ["dashboard:read", "purchase:create", "orders:read", "orders:manage", "po:read", "po:create", "grn:create", "inventory:read", "inventory:write", "messages:use", "support:use"],
  inventory_manager: ["dashboard:read", "orders:read", "grn:create", "inventory:read", "inventory:write", "po:read", "support:use"],
  finance_manager: ["dashboard:read", "orders:read", "po:read", "finance:read", "finance:write", "reports:read", "support:use"],
  pharmacist: ["dashboard:read", "purchase:create", "orders:read", "grn:create", "inventory:read", "inventory:write", "support:use"],
  viewer: ["dashboard:read", "orders:read", "po:read", "inventory:read"],
}

export const BUYER_TYPE_LABELS: Record<string, string> = {
  retail_pharmacy: "Retail pharmacy",
  medical_store: "Medical store",
  hospital: "Hospital",
  clinic: "Clinic",
  nursing_home: "Nursing home",
  wholesaler: "Authorized wholesaler",
  distributor: "Pharmaceutical distributor",
  diagnostic_center: "Diagnostic center",
  healthcare_institution: "Healthcare institution",
}
