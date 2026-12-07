import { api } from "@/lib/api/client"
import { createResource, useApiMutation, useApiQuery } from "@/lib/api/resource"
import type { InventoryItem, InventoryMovement } from "@/types/domain"

export interface InventoryItemInput {
  branchId: string
  productId?: string
  productName: string
  genericName?: string
  strength?: string
  batchNumber: string
  expiresAt: string
  quantity: number
  unit: string
  unitCost?: number
  reorderLevel?: number
}
export const inventory = createResource<InventoryItem, InventoryItemInput, { reorderLevel?: number }>("inventory", "/buyer/inventory/items")
export const inventoryMovements = createResource<InventoryMovement>("inventory-movements", "/buyer/inventory/movements")

export interface InventorySummary { skus: number; units: number; value: number; lowStock: number; nearExpiry: number; expired: number }
export const useInventorySummary = (branchId?: string) => useApiQuery<InventorySummary>(["inventory", "summary"], "/buyer/inventory/summary", { branchId })

export function useAdjustInventory() {
  return useApiMutation(
    (b: { itemId: string; type: "dispense" | "adjustment_in" | "adjustment_out" | "damaged" | "expired_writeoff" | "transfer_out" | "return_to_supplier"; quantity: number; reason: string; toBranchId?: string }) => api.post("/buyer/inventory/adjustments", b),
    { success: "Inventory updated", invalidate: ["inventory", "inventory-movements"] },
  )
}

export const usePurchaseHistory = (itemId?: string) =>
  useApiQuery<{ orderId: string; orderNumber: string; supplierName: string; quantity: number; unitPrice: number; receivedAt: string }[]>(["inventory", "history", itemId], `/buyer/inventory/items/${itemId}/purchase-history`, undefined, { enabled: !!itemId })
