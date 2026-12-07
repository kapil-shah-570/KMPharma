import { api } from "@/lib/api/client"
import { useApiQuery } from "@/lib/api/resource"

export type ValueFormat = "money" | "number" | "percent" | "text" | "date"

/** Generic report contract so every report renders through one component. */
export interface ReportResult {
  summary: { label: string; value: number; format: ValueFormat; change?: number }[]
  chart: { type: "line" | "bar" | "area"; xKey: string; series: { key: string; label: string; format: ValueFormat }[]; data: Record<string, string | number>[] }
  table: { columns: { key: string; label: string; format: ValueFormat; align?: "left" | "right" }[]; rows: Record<string, string | number | null>[] }
}

export const REPORTS = [
  { key: "monthly-sales", title: "Monthly sales", description: "Gross sales, net revenue and order count by month." },
  { key: "revenue-trends", title: "Revenue trends", description: "Daily revenue with moving average." },
  { key: "product-performance", title: "Product performance", description: "Units, revenue, margin and returns by product." },
  { key: "customer-performance", title: "Customer performance", description: "Revenue, order frequency and AOV by buyer." },
  { key: "regional-sales", title: "Regional sales", description: "Sales by province and district." },
  { key: "inventory-turnover", title: "Inventory turnover", description: "Turnover ratio and days of inventory by product." },
  { key: "expiry-losses", title: "Expiry losses", description: "Value written off due to expiry, by batch and product." },
  { key: "discount-performance", title: "Discount performance", description: "Promotion redemptions, discount cost and incremental revenue." },
  { key: "outstanding-payments", title: "Outstanding payments", description: "Receivables by buyer and aging." },
  { key: "order-fulfilment", title: "Order fulfilment", description: "Confirmation time, fill rate, on-time delivery." },
] as const

export type ReportKey = (typeof REPORTS)[number]["key"]

export function useReport(key: ReportKey, params: { from: string; to: string; groupBy?: string }) {
  return useApiQuery<ReportResult>(["reports", key], `/company/reports/${key}`, params)
}

export const exportReport = (key: ReportKey, params: { from: string; to: string; format: "csv" | "xlsx" | "pdf" }) =>
  api.download(`/company/reports/${key}/export`, params, `${key}-${params.from}-${params.to}.${params.format}`)
