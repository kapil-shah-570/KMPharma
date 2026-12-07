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
  { key: "gmv", title: "Gross merchandise value", description: "GMV by month, seller, category and buyer type." },
  { key: "net-revenue", title: "Net platform revenue", description: "Commission + fees + subscriptions − gateway fees − refunds absorbed." },
  { key: "commission", title: "Commission revenue", description: "Commission by rule version, category and seller." },
  { key: "refunds", title: "Refunds", description: "Refund volume, reasons and funding source." },
  { key: "settlements", title: "Seller settlements", description: "Payouts, holds and outstanding balances." },
  { key: "gateway-fees", title: "Payment gateway fees", description: "Fees and success rates per gateway." },
  { key: "subscriptions", title: "Subscription revenue", description: "MRR, churn and plan mix." },
  { key: "tax", title: "Tax reports", description: "VAT on commission/fees and TDS withheld on payouts." },
  { key: "reconciliation", title: "Reconciliation", description: "Matched vs unmatched gateway and bank records." },
] as const

export type ReportKey = (typeof REPORTS)[number]["key"]

export function useReport(key: ReportKey, params: { from: string; to: string; groupBy?: string }) {
  return useApiQuery<ReportResult>(["reports", key], `/admin/reports/${key}`, params)
}

export const exportReport = (key: ReportKey, params: { from: string; to: string; format: "csv" | "xlsx" | "pdf" }) =>
  api.download(`/admin/reports/${key}/export`, params, `${key}-${params.from}-${params.to}.${params.format}`)
