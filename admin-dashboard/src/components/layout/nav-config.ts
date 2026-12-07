import {
  BadgePercent, Building2, Coins, CreditCard, FileBarChart, FolderTree, Gavel, LayoutDashboard,
  LifeBuoy, Megaphone, Package, RotateCcw, ScrollText, Settings, ShieldCheck, ShoppingCart, Store, Truck, UserCog, Users,
} from "lucide-react"
import { PERMISSIONS as P } from "@/lib/permissions"

export interface NavItem { title: string; href: string; icon: React.ComponentType<{ className?: string }>; permission?: string; children?: { title: string; href: string; permission?: string }[] }
export interface NavSection { label: string; items: NavItem[] }

export const NAV: NavSection[] = [
  { label: "Overview", items: [{ title: "Dashboard", href: "/dashboard", icon: LayoutDashboard, permission: P.dashboard }] },
  {
    label: "Participants",
    items: [
      { title: "Companies", href: "/companies", icon: Building2, permission: P.companiesRead, children: [
        { title: "All companies", href: "/companies" },
        { title: "Verification queue", href: "/companies?status=pending" },
        { title: "License expiry", href: "/companies?licenseExpiring=30" },
      ] },
      { title: "Buyers", href: "/buyers", icon: Users, permission: P.buyersRead, children: [
        { title: "All buyers", href: "/buyers" },
        { title: "Verification queue", href: "/buyers?status=pending" },
        { title: "Risk flagged", href: "/buyers?risk=flagged" },
      ] },
    ],
  },
  {
    label: "Catalogue & compliance",
    items: [
      { title: "Products", href: "/products", icon: Package, permission: P.productsRead, children: [
        { title: "All products", href: "/products" },
        { title: "Approval queue", href: "/products?status=pending_approval" },
        { title: "Duplicates", href: "/products/duplicates" },
        { title: "Restricted", href: "/products?restricted=true" },
      ] },
      { title: "Catalogue setup", href: "/catalog", icon: FolderTree, permission: P.catalogManage },
      { title: "Compliance", href: "/compliance", icon: ShieldCheck, permission: P.complianceRead, children: [
        { title: "Overview", href: "/compliance" },
        { title: "License reviews", href: "/compliance/licenses" },
        { title: "Product registrations", href: "/compliance/registrations" },
        { title: "Suspicious transactions", href: "/compliance/suspicious" },
        { title: "Regulatory rules", href: "/compliance/rules" },
        { title: "Notices", href: "/compliance/notices" },
      ] },
      { title: "Returns & recalls", href: "/recalls", icon: RotateCcw, permission: P.recallsManage, children: [
        { title: "Recalls", href: "/recalls" },
        { title: "Returns & damage reports", href: "/recalls/returns" },
      ] },
    ],
  },
  {
    label: "Operations",
    items: [
      { title: "Orders", href: "/orders", icon: ShoppingCart, permission: P.ordersRead, children: [
        { title: "All orders", href: "/orders" },
        { title: "Cancellation requests", href: "/orders?cancellation=requested" },
        { title: "On hold", href: "/orders?onHold=true" },
      ] },
      { title: "Disputes", href: "/disputes", icon: Gavel, permission: P.disputesRead },
      { title: "Logistics", href: "/logistics", icon: Truck, permission: P.logisticsRead, children: [
        { title: "Shipments", href: "/logistics" },
        { title: "Cold-chain excursions", href: "/logistics/excursions" },
        { title: "Logistics partners", href: "/logistics/partners" },
        { title: "Seller warehouses", href: "/logistics/warehouses" },
        { title: "Delivery performance", href: "/logistics/performance" },
      ] },
      { title: "Support", href: "/support", icon: LifeBuoy, permission: P.supportRead },
    ],
  },
  {
    label: "Money",
    items: [
      { title: "Payments", href: "/finance", icon: CreditCard, permission: P.financeRead, children: [
        { title: "Transactions", href: "/finance" },
        { title: "Refunds", href: "/finance/refunds" },
        { title: "Seller balances", href: "/finance/balances" },
        { title: "Settlements", href: "/finance/settlements" },
        { title: "Reconciliation", href: "/finance/reconciliation" },
        { title: "Adjustments", href: "/finance/adjustments" },
      ] },
      { title: "Commissions", href: "/commissions", icon: Coins, permission: P.financeRead, children: [
        { title: "Rules", href: "/commissions" },
        { title: "Commission ledger", href: "/commissions/ledger" },
      ] },
      { title: "Subscriptions", href: "/subscriptions", icon: Store, permission: P.subscriptionsManage, children: [
        { title: "Plans", href: "/subscriptions" },
        { title: "Subscribers", href: "/subscriptions/subscribers" },
        { title: "Invoices", href: "/subscriptions/invoices" },
      ] },
      { title: "Financial reports", href: "/reports", icon: FileBarChart, permission: P.reportsRead },
    ],
  },
  {
    label: "Growth & comms",
    items: [
      { title: "Promotions", href: "/promotions", icon: BadgePercent, permission: P.promotionsManage, children: [
        { title: "Seller promotions", href: "/promotions" },
        { title: "Featured placements", href: "/promotions/placements" },
        { title: "Banners", href: "/promotions/banners" },
        { title: "Coupons", href: "/promotions/coupons" },
      ] },
      { title: "Communications", href: "/communications", icon: Megaphone, permission: P.communicationsManage, children: [
        { title: "Announcements", href: "/communications" },
        { title: "Templates", href: "/communications/templates" },
      ] },
    ],
  },
  {
    label: "Administration",
    items: [
      { title: "Administrators", href: "/admins", icon: UserCog, permission: P.adminsManage, children: [
        { title: "Admin users", href: "/admins" },
        { title: "Roles & permissions", href: "/admins/roles" },
        { title: "Login history", href: "/admins/logins" },
      ] },
      { title: "Audit log", href: "/audit", icon: ScrollText, permission: P.auditRead },
      { title: "Settings", href: "/settings", icon: Settings, permission: P.settingsManage },
    ],
  },
]

export const SEGMENT_LABELS: Record<string, string> = {
  dashboard: "Dashboard", companies: "Companies", buyers: "Buyers", products: "Products", duplicates: "Duplicates", catalog: "Catalogue",
  compliance: "Compliance", licenses: "License reviews", registrations: "Registrations", suspicious: "Suspicious", rules: "Rules", notices: "Notices",
  recalls: "Recalls", returns: "Returns", orders: "Orders", disputes: "Disputes", logistics: "Logistics", excursions: "Excursions", partners: "Partners",
  warehouses: "Warehouses", performance: "Performance", support: "Support", finance: "Payments", refunds: "Refunds", balances: "Balances",
  settlements: "Settlements", reconciliation: "Reconciliation", adjustments: "Adjustments", commissions: "Commissions", ledger: "Ledger",
  subscriptions: "Subscriptions", subscribers: "Subscribers", invoices: "Invoices", reports: "Reports", promotions: "Promotions",
  placements: "Placements", banners: "Banners", coupons: "Coupons", communications: "Communications", templates: "Templates",
  admins: "Administrators", roles: "Roles", logins: "Login history", audit: "Audit log", tasks: "Tasks", settings: "Settings",
  account: "My account", security: "Security", new: "New",
}
