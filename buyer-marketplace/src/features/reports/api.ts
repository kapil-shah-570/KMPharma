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
  { key: "spend-summary", title: "Spend summary", description: "Monthly purchases, orders and average order value." },
  { key: "spend-by-supplier", title: "Spend by supplier", description: "Purchases, savings and on-time rate per supplier." },
  { key: "spend-by-branch", title: "Spend by branch", description: "Organization-level purchasing by branch." },
  { key: "spend-by-category", title: "Spend by category", description: "Therapeutic category breakdown." },
  { key: "product-purchases", title: "Product purchases", description: "Units, average price and price trend by product." },
  { key: "savings", title: "Savings & discounts", description: "Contract, tier and promotional savings vs base price." },
  { key: "fulfilment", title: "Supplier fulfilment", description: "Fill rate, lead time and delivery performance." },
  { key: "payables", title: "Payables & aging", description: "Outstanding invoices and payment timeliness." },
  { key: "inventory-expiry", title: "Inventory & expiry", description: "Stock value, turnover and expiry write-offs by branch." },
  { key: "approvals", title: "Approval cycle time", description: "PO approval turnaround by approver and branch." },
] as const

export type ReportKey = (typeof REPORTS)[number]["key"]

export function useReport(key: ReportKey, params: { from: string; to: string; groupBy?: string }) {
  return useApiQuery<ReportResult>(["reports", key], `/buyer/reports/${key}`, params)
}

export const exportReport = (key: ReportKey, params: { from: string; to: string; format: "csv" | "xlsx" | "pdf" }) =>
  api.download(`/buyer/reports/${key}/export`, params, `${key}-${params.from}-${params.to}.${params.format}`)
