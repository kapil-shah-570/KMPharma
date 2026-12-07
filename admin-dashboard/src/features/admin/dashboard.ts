import { useApiQuery } from "@/lib/api/resource"
import type { RangeValue } from "@/components/common/date-range-filter"

type K = { value: number; change?: number | null }
export interface GlobalOverview {
  kpis: {
    companies: K; verifiedCompanies: K; pendingCompanies: K; suspendedCompanies: K
    buyers: K; verifiedPharmacies: K; verifiedHospitals: K
    products: K; pendingProducts: K; activeProducts: K; restrictedProducts: K
    orders: K; completedOrders: K; cancelledOrders: K
    gmv: K; platformRevenue: K; commissionRevenue: K; outstandingSettlements: K
    paymentTransactions: K; failedPayments: K; openDisputes: K; pendingReturns: K
  }
  revenue: { month: string; platformRevenue: number; commission: number; subscriptions: number; fees: number }[]
  orderGrowth: { month: string; orders: number; gmv: number }[]
  participantGrowth: { month: string; sellers: number; buyers: number }[]
  categoryDistribution: { category: string; products: number; gmv: number }[]
  geography: { province: string; buyers: number; sellers: number; gmv: number }[]
  transactions: { date: string; success: number; failed: number; volume: number }[]
}
export const useGlobalOverview = (r: RangeValue) => useApiQuery<GlobalOverview>(["analytics", "global"], "/admin/analytics/overview", { from: r.from, to: r.to })
