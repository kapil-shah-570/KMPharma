"use client"

import { api } from "@/lib/api/client"
import { createResource, useApiMutation, useApiQuery } from "@/lib/api/resource"
import type { Batch, InventoryAlert, Recall, StockMovement, StockTransfer, Warehouse } from "@/types/domain"

export const warehouses = createResource<Warehouse>("warehouses", "/company/warehouses")
export const batches = createResource<Batch, ReceiveStockInput>("batches", "/company/inventory/batches")
export const movements = createResource<StockMovement>("stock-movements", "/company/inventory/movements")
export const transfers = createResource<StockTransfer, TransferInput>("transfers", "/company/inventory/transfers")
export const alerts = createResource<InventoryAlert>("inventory-alerts", "/company/inventory/alerts")
export const recalls = createResource<Recall, RecallInput>("recalls", "/company/inventory/recalls")

export interface ReceiveStockInput {
  productId: string
  variantId?: string
  warehouseId: string
  batchNumber: string
  manufacturedAt: string
  expiresAt: string
  quantity: number
  costPrice?: number
  reference?: string
  quarantine: boolean
}

export interface AdjustmentInput {
  batchId: string
  type: "increase" | "decrease" | "damage" | "quarantine" | "release_quarantine" | "return"
  quantity: number
  reason: string
}

export interface TransferInput {
  fromWarehouseId: string
  toWarehouseId: string
  items: { batchId: string; quantity: number }[]
  notes?: string
}

export interface RecallInput {
  productId: string
  batchIds: string[]
  reason: string
  severity: "class_i" | "class_ii" | "class_iii"
  notifyBuyers: boolean
}

export interface InventorySummary {
  totalSkus: number
  totalUnits: number
  availableUnits: number
  reservedUnits: number
  quarantinedUnits: number
  damagedUnits: number
  lowStock: number
  nearExpiry: number
  expired: number
  stockValue: number
}

export function useInventorySummary(params?: { warehouseId?: string }) {
  return useApiQuery<InventorySummary>(["batches", "summary"], "/company/inventory/summary", params)
}

export function useAdjustStock() {
  return useApiMutation((body: AdjustmentInput) => api.post<StockMovement>("/company/inventory/adjustments", body), {
    success: "Stock adjusted",
    invalidate: ["batches", "stock-movements", "inventory-alerts", "products"],
  })
}

export function useBatchTrace(batchId: string) {
  return useApiQuery<{ orders: { id: string; number: string; buyer: string; quantity: number; shippedAt?: string }[] }>(
    ["batches", "trace", batchId],
    `/company/inventory/batches/${batchId}/trace`,
  )
}
