/** Single source of truth for permission strings. Mirrors the three frontends. */
export type Portal = "seller" | "buyer" | "admin"

export const SELLER_PERMISSIONS = [
  "dashboard:read", "products:read", "products:write", "pricing:read", "pricing:write", "promotions:read", "promotions:write",
  "inventory:read", "inventory:write", "orders:read", "orders:write", "rfq:read", "rfq:write", "customers:read", "customers:write",
  "contracts:read", "contracts:write", "finance:read", "finance:write", "logistics:read", "logistics:write", "employees:manage",
  "messages:use", "reports:read", "settings:manage", "support:use",
] as const

export const BUYER_PERMISSIONS = [
  "dashboard:read", "purchase:create", "orders:read", "orders:manage", "po:read", "po:create", "po:approve", "grn:create",
  "rfq:read", "rfq:manage", "inventory:read", "inventory:write", "finance:read", "finance:write", "suppliers:manage",
  "messages:use", "reviews:write", "reports:read", "org:manage", "employees:manage", "support:use",
] as const

export const ADMIN_PERMISSIONS = [
  "dashboard:read", "companies:read", "companies:verify", "companies:suspend", "buyers:read", "buyers:verify", "buyers:suspend",
  "buyers:limits", "products:read", "products:moderate", "catalog:manage", "compliance:read", "compliance:manage", "compliance:rules",
  "documents:view", "orders:read", "orders:intervene", "disputes:read", "disputes:resolve", "finance:read", "finance:manage",
  "settlements:approve", "commissions:manage", "subscriptions:manage", "promotions:manage", "logistics:read", "logistics:manage",
  "recalls:manage", "support:read", "support:manage", "communications:manage", "reports:read", "admins:manage", "audit:read",
  "settings:manage",
] as const

export const PERMISSIONS_BY_PORTAL: Record<Portal, readonly string[]> = { seller: SELLER_PERMISSIONS, buyer: BUYER_PERMISSIONS, admin: ADMIN_PERMISSIONS }

/** Role presets (system roles). Owner/super_admin implicitly hold every permission of their portal. */
export const ROLE_PRESETS: Record<Portal, Record<string, readonly string[]>> = {
  seller: {
    owner: SELLER_PERMISSIONS,
    sales_manager: ["dashboard:read", "products:read", "pricing:read", "pricing:write", "promotions:read", "promotions:write", "orders:read", "rfq:read", "rfq:write", "customers:read", "customers:write", "contracts:read", "contracts:write", "messages:use", "reports:read", "support:use"],
    product_manager: ["dashboard:read", "products:read", "products:write", "pricing:read", "promotions:read", "inventory:read", "messages:use", "support:use"],
    inventory_manager: ["dashboard:read", "products:read", "inventory:read", "inventory:write", "logistics:read", "reports:read", "support:use"],
    warehouse_manager: ["dashboard:read", "inventory:read", "inventory:write", "orders:read", "logistics:read", "logistics:write", "support:use"],
    finance_manager: ["dashboard:read", "orders:read", "customers:read", "finance:read", "finance:write", "reports:read", "support:use"],
    order_manager: ["dashboard:read", "products:read", "inventory:read", "orders:read", "orders:write", "logistics:read", "logistics:write", "customers:read", "messages:use", "support:use"],
    customer_support: ["dashboard:read", "orders:read", "customers:read", "rfq:read", "messages:use", "support:use"],
  },
  buyer: {
    owner: BUYER_PERMISSIONS,
    purchase_manager: ["dashboard:read", "purchase:create", "orders:read", "orders:manage", "po:read", "po:create", "po:approve", "grn:create", "rfq:read", "rfq:manage", "suppliers:manage", "messages:use", "reviews:write", "reports:read", "support:use", "inventory:read"],
    purchaser: ["dashboard:read", "purchase:create", "orders:read", "po:read", "po:create", "rfq:read", "rfq:manage", "messages:use", "support:use"],
    approver: ["dashboard:read", "orders:read", "po:read", "po:approve", "rfq:read", "finance:read", "reports:read"],
    branch_manager: ["dashboard:read", "purchase:create", "orders:read", "orders:manage", "po:read", "po:create", "grn:create", "inventory:read", "inventory:write", "messages:use", "support:use"],
    inventory_manager: ["dashboard:read", "orders:read", "grn:create", "inventory:read", "inventory:write", "po:read", "support:use"],
    finance_manager: ["dashboard:read", "orders:read", "po:read", "finance:read", "finance:write", "reports:read", "support:use"],
    pharmacist: ["dashboard:read", "purchase:create", "orders:read", "grn:create", "inventory:read", "inventory:write", "support:use"],
    viewer: ["dashboard:read", "orders:read", "po:read", "inventory:read"],
  },
  admin: {
    super_admin: ADMIN_PERMISSIONS,
    platform_admin: ADMIN_PERMISSIONS.filter((p) => !["admins:manage", "settings:manage"].includes(p)),
    compliance_admin: ["dashboard:read", "companies:read", "buyers:read", "products:read", "compliance:read", "compliance:manage", "compliance:rules", "documents:view", "recalls:manage", "audit:read", "orders:read"],
    seller_verification: ["dashboard:read", "companies:read", "companies:verify", "documents:view", "compliance:read"],
    buyer_verification: ["dashboard:read", "buyers:read", "buyers:verify", "buyers:limits", "documents:view", "compliance:read"],
    product_admin: ["dashboard:read", "products:read", "products:moderate", "catalog:manage", "companies:read", "promotions:manage"],
    finance_admin: ["dashboard:read", "finance:read", "finance:manage", "settlements:approve", "commissions:manage", "subscriptions:manage", "reports:read", "orders:read"],
    support_admin: ["dashboard:read", "support:read", "support:manage", "communications:manage", "orders:read", "disputes:read", "disputes:resolve", "companies:read", "buyers:read"],
    logistics_admin: ["dashboard:read", "logistics:read", "logistics:manage", "orders:read", "recalls:manage"],
  },
}

export const OWNER_ROLE: Record<Portal, string> = { seller: "owner", buyer: "owner", admin: "super_admin" }

export function sanitizePermissions(portal: Portal, perms: string[]) {
  const allowed = new Set(PERMISSIONS_BY_PORTAL[portal])
  return [...new Set(perms.filter((p) => allowed.has(p)))]
}
