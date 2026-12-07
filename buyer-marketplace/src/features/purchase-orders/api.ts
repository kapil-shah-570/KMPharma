import { api } from "@/lib/api/client"
import { createResource } from "@/lib/api/resource"
import type { GoodsReceipt, PurchaseOrder } from "@/types/domain"

export interface POInput {
  branchId: string
  requiredBy?: string
  notes?: string
  items: { productId: string; quantity: number }[]
  submit?: boolean
  amendmentReason?: string
}

export const purchaseOrders = createResource<PurchaseOrder, POInput>("purchase-orders", "/buyer/purchase-orders")

export interface GRNInput {
  orderId: string
  shipmentId?: string
  items: { orderItemId: string; receivedQty: number; acceptedQty: number; rejectedQty: number; batchNumber: string; expiresAt: string; rejectionReason?: string }[]
  addToInventory: boolean
  notes?: string
}
export const goodsReceipts = createResource<GoodsReceipt, GRNInput>("goods-receipts", "/buyer/goods-receipts")

export function usePOActions() {
  const inv = ["orders", "analytics"]
  return {
    submit: purchaseOrders.useAction("submit", { success: "Submitted for approval" }),
    approve: purchaseOrders.useAction<{ comment?: string }>("approve", { success: "Purchase order approved", invalidate: inv }),
    reject: purchaseOrders.useAction<{ comment: string }>("reject", { success: "Purchase order rejected" }),
    place: purchaseOrders.useAction("place", { success: "Sent to suppliers. Supplier orders created.", invalidate: inv }),
    cancel: purchaseOrders.useAction<{ reason: string }>("cancel", { success: "Purchase order cancelled", invalidate: inv }),
    close: purchaseOrders.useAction("close", { success: "Purchase order closed" }),
  }
}

export const downloadPoPdf = (id: string, number: string) => api.download(`/buyer/purchase-orders/${id}/pdf`, undefined, `${number}.pdf`)
