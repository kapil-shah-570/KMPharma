"use client"

import { api } from "@/lib/api/client"
import { createResource, useApiMutation } from "@/lib/api/resource"

export type StockLevelState = "ok" | "low" | "out"

/** Per-product stock position (GET /company/inventory/stock-levels). */
export interface StockLevel {
  id: string
  productId: string
  name: string
  sku: string
  strength?: string
  onHand: number
  reserved: number
  quarantined: number
  damaged: number
  available: number
  pendingOrders: number
  openOrders: number
  threshold: number
  level: StockLevelState
  suggestedReorder: number
}
export interface StockSummary { products: number; low: number; out: number; pendingUnits: number }

export interface StockReportItem { productId: string; name: string; sku: string; strength?: string; onHand: number; reserved: number; available: number; pendingOrders: number; openOrders: number; threshold: number; level: "low" | "out"; suggestedReorder: number }
export interface StockReport {
  id: string
  date: string
  generatedAt: string
  trigger: "schedule" | "manual"
  generatedBy?: { id: string; name: string }
  counts: { products: number; low: number; out: number; pendingUnits: number; suggestedUnits: number }
  items?: StockReportItem[]
}

export const stockLevels = createResource<StockLevel>("stock-levels", "/company/inventory/stock-levels")
export const stockReports = createResource<StockReport>("stock-reports", "/company/inventory/stock-reports")

/** Low-stock threshold for one product (units). */
export function useSetThreshold() {
  return useApiMutation((b: { productId: string; threshold: number }) => api.patch(`/company/products/${b.productId}`, { lowStockThreshold: b.threshold }), {
    success: "Threshold updated",
    invalidate: ["stock-levels", "inventory-alerts", "products"],
  })
}

export function useGenerateReport() {
  return useApiMutation(() => api.post<StockReport>("/company/inventory/stock-reports/generate"), { success: "Today's report is ready", invalidate: ["stock-reports"] })
}

export const downloadReport = (r: StockReport, format: "csv" | "xlsx") =>
  api.download(`/company/inventory/stock-reports/${r.id}/export`, { format }, `reorder-report-${r.date}.${format}`)
