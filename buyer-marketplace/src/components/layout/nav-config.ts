import {
  BarChart3, Boxes, Building2, ClipboardList, FileCheck2, Heart, LayoutDashboard, LifeBuoy, MessageSquare,
  Package, RefreshCw, Settings, Star, UserCog, Wallet,
} from "lucide-react"
import { PERMISSIONS as P } from "@/lib/permissions"

export interface NavItem {
  title: string
  href: string
  icon: React.ComponentType<{ className?: string }>
  permission?: string
  children?: { title: string; href: string; permission?: string }[]
}
export interface NavSection { label: string; items: NavItem[] }

export const NAV: NavSection[] = [
  { label: "Overview", items: [{ title: "Dashboard", href: "/account", icon: LayoutDashboard, permission: P.dashboardView }] },
  {
    label: "Purchasing",
    items: [
      { title: "Orders", href: "/account/orders", icon: Package, permission: P.ordersRead, children: [
        { title: "All orders", href: "/account/orders" },
        { title: "Returns & replacements", href: "/account/orders/returns" },
        { title: "Disputes", href: "/account/orders/disputes" },
      ] },
      { title: "Purchase orders", href: "/account/purchase-orders", icon: FileCheck2, permission: P.poRead, children: [
        { title: "All POs", href: "/account/purchase-orders" },
        { title: "Awaiting my approval", href: "/account/purchase-orders/approvals", permission: P.poApprove },
        { title: "Goods received", href: "/account/purchase-orders/grn" },
      ] },
      { title: "RFQs & quotes", href: "/account/rfqs", icon: ClipboardList, permission: P.rfqRead },
      { title: "Smart reorder", href: "/account/reorder", icon: RefreshCw, permission: P.purchase },
      { title: "Suppliers", href: "/account/suppliers", icon: Heart },
    ],
  },
  {
    label: "Inventory",
    items: [
      { title: "Inventory", href: "/account/inventory", icon: Boxes, permission: P.inventoryRead, children: [
        { title: "Stock & batches", href: "/account/inventory" },
        { title: "Movements", href: "/account/inventory/movements" },
        { title: "Alerts", href: "/account/inventory/alerts" },
      ] },
    ],
  },
  {
    label: "Finance",
    items: [
      { title: "Finance", href: "/account/finance", icon: Wallet, permission: P.financeRead, children: [
        { title: "Invoices", href: "/account/finance" },
        { title: "Payments", href: "/account/finance/payments" },
        { title: "Credit accounts", href: "/account/finance/credit" },
        { title: "Credit notes & refunds", href: "/account/finance/credit-notes" },
      ] },
      { title: "Reports", href: "/account/reports", icon: BarChart3, permission: P.reportsRead },
    ],
  },
  {
    label: "Communication",
    items: [
      { title: "Messages", href: "/account/messages", icon: MessageSquare, permission: P.messagesUse },
      { title: "Reviews", href: "/account/reviews", icon: Star },
      { title: "Support", href: "/account/support", icon: LifeBuoy, permission: P.supportUse },
    ],
  },
  {
    label: "Organization",
    items: [
      { title: "Organization", href: "/account/organization", icon: Building2, children: [
        { title: "Profile & licenses", href: "/account/organization" },
        { title: "Branches & addresses", href: "/account/organization/branches", permission: P.orgManage },
        { title: "Approval workflows", href: "/account/organization/approvals", permission: P.employeesManage },
      ] },
      { title: "Employees", href: "/account/employees", icon: UserCog, permission: P.employeesManage },
      { title: "Settings", href: "/account/settings/profile", icon: Settings },
    ],
  },
]

export const SEGMENT_LABELS: Record<string, string> = {
  account: "Dashboard", orders: "Orders", returns: "Returns", disputes: "Disputes", "purchase-orders": "Purchase orders",
  approvals: "Approvals", grn: "Goods received", rfqs: "RFQs", new: "New", reorder: "Smart reorder", suppliers: "Suppliers",
  inventory: "Inventory", movements: "Movements", alerts: "Alerts", finance: "Finance", payments: "Payments", credit: "Credit accounts",
  "credit-notes": "Credit notes & refunds", reports: "Reports", messages: "Messages", reviews: "Reviews", support: "Support",
  organization: "Organization", branches: "Branches", employees: "Employees", settings: "Settings", profile: "My profile",
  security: "Security", notifications: "Notifications", edit: "Edit",
}
