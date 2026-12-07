"use client"

import { useApiQuery } from "@/lib/api/resource"
import type { RangeValue } from "@/components/common/date-range-filter"

export interface KPI {
  value: number
  change?: number | null
}

export interface DashboardOverview {
  kpis: {
    totalProducts: KPI
    activeProducts: KPI
    pendingProductApprovals: KPI
    totalOrders: KPI
    pendingOrders: KPI
    completedOrders: KPI
    cancelledOrders: KPI
    totalSales: KPI
    grossOrderValue: KPI
    netRevenue: KPI
    outstandingInvoices: KPI
    totalCustomers: KPI
    repeatCustomers: KPI
    lowStockProducts: KPI
    nearExpiryBatches: KPI
  }
  salesTrend: { date: string; gross: number; net: number; orders: number }[]
  bestSellers: { productId: string; name: string; quantity: number; revenue: number }[]
  salesByCategory: { category: string; revenue: number }[]
  salesByRegion: { region: string; revenue: number; orders: number }[]
  topBuyers: { id: string; name: string; type: string; orders: number; revenue: number }[]
  recentTransactions: { id: string; type: "payment" | "refund" | "settlement" | "credit_note"; reference: string; party: string; amount: number; status: string; createdAt: string }[]
}

export function useDashboardOverview(range: RangeValue) {
  return useApiQuery<DashboardOverview>(["analytics", "overview"], "/company/analytics/overview", { from: range.from, to: range.to })
}
