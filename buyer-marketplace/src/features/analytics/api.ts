import { useApiQuery } from "@/lib/api/resource"
import type { RangeValue } from "@/components/common/date-range-filter"
import type { SupplierSummary } from "@/types/domain"

export interface BuyerOverview {
  kpis: {
    totalPurchases: { value: number; change?: number | null }
    totalOrders: { value: number; change?: number | null }
    pendingOrders: { value: number }
    deliveredOrders: { value: number }
    outstandingInvoices: { value: number; overdue: number }
    creditLimit: { value: number }
    creditRemaining: { value: number }
    pendingApprovals: { value: number }
  }
  monthlySpending: { month: string; amount: number }[]
  spendBySupplier: { supplier: string; amount: number }[]
  frequentProducts: { productId: string; slug: string; name: string; timesOrdered: number; totalQty: number; lastUnitPrice: number }[]
  recentOrders: { id: string; number: string; supplierName: string; total: number; status: string; placedAt: string }[]
  favouriteSuppliers: (SupplierSummary & { orders: number; spend: number })[]
}

export function useBuyerOverview(range: RangeValue, branchId?: string) {
  return useApiQuery<BuyerOverview>(["analytics", "overview"], "/buyer/analytics/overview", { from: range.from, to: range.to, branchId })
}
