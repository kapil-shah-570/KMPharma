import {
  BarChart3, Boxes, Building2, ClipboardList, FileSignature, FileText, LayoutDashboard, LifeBuoy, MessageSquare,
  Package, Percent, Settings, ShoppingCart, Tags, Truck, Users, UserCog, Wallet,
} from "lucide-react"
import { PERMISSIONS as P } from "@/lib/permissions"

export interface NavItem {
  title: string
  href: string
  icon: React.ComponentType<{ className?: string }>
  permission?: string
  children?: { title: string; href: string; permission?: string }[]
}

export interface NavSection {
  label: string
  items: NavItem[]
}

export const NAV: NavSection[] = [
  {
    label: "Overview",
    items: [{ title: "Dashboard", href: "/dashboard", icon: LayoutDashboard, permission: P.dashboardView }],
  },
  {
    label: "Catalog",
    items: [
      { title: "Products", href: "/products", icon: Package, permission: P.productsRead, children: [
        { title: "All products", href: "/products" },
        { title: "Add product", href: "/products/new", permission: P.productsWrite },
        { title: "Bulk import", href: "/products/import", permission: P.productsWrite },
      ] },
      { title: "Pricing", href: "/pricing", icon: Tags, permission: P.pricingRead, children: [
        { title: "Price rules", href: "/pricing" },
        { title: "Price history", href: "/pricing/history" },
      ] },
      { title: "Promotions", href: "/promotions", icon: Percent, permission: P.promotionsRead, children: [
        { title: "All schemes", href: "/promotions" },
        { title: "Discount calculator", href: "/promotions/calculator" },
      ] },
    ],
  },
  {
    label: "Operations",
    items: [
      { title: "Inventory", href: "/inventory", icon: Boxes, permission: P.inventoryRead, children: [
        { title: "Stock & batches", href: "/inventory" },
        { title: "Stock levels", href: "/inventory/stock-levels" },
        { title: "Daily reorder reports", href: "/inventory/reports" },
        { title: "Stock movements", href: "/inventory/movements" },
        { title: "Transfers", href: "/inventory/transfers" },
        { title: "Alerts", href: "/inventory/alerts" },
        { title: "Recalls", href: "/inventory/recalls" },
      ] },
      { title: "Orders", href: "/orders", icon: ShoppingCart, permission: P.ordersRead, children: [
        { title: "All orders", href: "/orders" },
        { title: "Returns & replacements", href: "/orders/returns" },
        { title: "Disputes", href: "/orders/disputes" },
      ] },
      { title: "RFQs & quotations", href: "/rfqs", icon: ClipboardList, permission: P.rfqRead },
      { title: "Logistics", href: "/logistics", icon: Truck, permission: P.logisticsRead, children: [
        { title: "Shipments", href: "/logistics" },
        { title: "Delivery partners", href: "/logistics/partners" },
      ] },
    ],
  },
  {
    label: "Customers",
    items: [
      { title: "Customers", href: "/customers", icon: Building2, permission: P.customersRead },
      { title: "Contracts", href: "/contracts", icon: FileSignature, permission: P.contractsRead },
      { title: "Messages", href: "/messages", icon: MessageSquare, permission: P.messagesUse },
    ],
  },
  {
    label: "Finance & insights",
    items: [
      { title: "Finance", href: "/finance", icon: Wallet, permission: P.financeRead, children: [
        { title: "Invoices", href: "/finance" },
        { title: "Payments", href: "/finance/payments" },
        { title: "Credit notes", href: "/finance/credit-notes" },
        { title: "Refunds", href: "/finance/refunds" },
        { title: "Settlements", href: "/finance/settlements" },
        { title: "Tax & statements", href: "/finance/tax" },
      ] },
      { title: "Reports", href: "/reports", icon: BarChart3, permission: P.reportsRead },
    ],
  },
  {
    label: "Organization",
    items: [
      { title: "Employees", href: "/employees", icon: UserCog, permission: P.employeesManage },
      { title: "Support", href: "/support", icon: LifeBuoy, permission: P.supportUse },
      { title: "Settings", href: "/settings", icon: Settings },
    ],
  },
]

/** Route segment → breadcrumb label */
export const SEGMENT_LABELS: Record<string, string> = {
  dashboard: "Dashboard", products: "Products", new: "New", edit: "Edit", import: "Bulk import", pricing: "Pricing",
  history: "History", promotions: "Promotions", calculator: "Calculator", inventory: "Inventory", movements: "Movements",
  transfers: "Transfers", alerts: "Alerts", recalls: "Recalls", orders: "Orders", returns: "Returns", disputes: "Disputes",
  rfqs: "RFQs", logistics: "Logistics", partners: "Delivery partners", customers: "Customers", contracts: "Contracts",
  messages: "Messages", finance: "Finance", payments: "Payments", "credit-notes": "Credit notes", refunds: "Refunds",
  settlements: "Settlements", tax: "Tax & statements", reports: "Reports", employees: "Employees", support: "Support",
  settings: "Settings", profile: "Company profile", branches: "Branches", licenses: "Licenses", warehouses: "Warehouses",
  payment: "Payment information", notifications: "Notifications", security: "Security", integrations: "API & integrations",
  account: "My account", batches: "Batches", "stock-levels": "Stock levels",
}

export { FileText, Users }
