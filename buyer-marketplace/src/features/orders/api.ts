"use client"

import { api } from "@/lib/api/client"
import { createResource } from "@/lib/api/resource"
import type { BuyerOrder, Dispute, ReturnRequest } from "@/types/domain"

export const orders = createResource<BuyerOrder>("orders", "/buyer/orders")
export const returns = createResource<ReturnRequest, { orderId: string; type: "return" | "replacement"; items: { orderItemId: string; quantity: number; reason: string; batchNumber?: string }[]; attachmentIds: string[]; notes?: string }>("returns", "/buyer/returns")
export const disputes = createResource<Dispute, { orderId: string; subject: string; description: string; attachmentIds: string[] }>("disputes", "/buyer/disputes")

export const ORDER_STATUSES = ["pending", "confirmed", "processing", "partially_fulfilled", "packed", "shipped", "delivered", "completed", "cancellation_requested", "cancelled", "rejected", "returned", "disputed"] as const

export function useOrderActions() {
  return {
    cancel: orders.useAction<{ reason: string }>("cancel", { success: "Cancellation requested. The supplier will respond shortly." }),
    confirmDelivery: orders.useAction<{ shipmentId: string }>("confirm-delivery", { success: "Delivery confirmed" }),
  }
}

export const downloadInvoice = (invoiceId: string, number: string) => api.download(`/buyer/invoices/${invoiceId}/pdf`, undefined, `${number}.pdf`)
export const downloadOrderPdf = (orderId: string, number: string) => api.download(`/buyer/orders/${orderId}/pdf`, undefined, `${number}.pdf`)
