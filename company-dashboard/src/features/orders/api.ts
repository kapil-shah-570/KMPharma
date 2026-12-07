"use client"

import { api } from "@/lib/api/client"
import { createResource, useApiMutation } from "@/lib/api/resource"
import type { Dispute, Order, ReturnRequest } from "@/types/domain"

export const orders = createResource<Order>("orders", "/company/orders")
export const returns = createResource<ReturnRequest>("returns", "/company/returns")
export const disputes = createResource<Dispute>("disputes", "/company/disputes")

export const ORDER_STATUSES = [
  "pending", "confirmed", "processing", "partially_fulfilled", "packed", "shipped", "delivered", "completed",
  "cancellation_requested", "cancelled", "rejected", "returned", "disputed",
] as const

const INV = ["batches", "stock-movements", "shipments", "invoices", "products"]

export function useOrderActions() {
  return {
    confirm: orders.useAction<{ note?: string }>("confirm", { success: "Order confirmed. Stock has been reserved.", invalidate: INV }),
    reject: orders.useAction<{ reason: string }>("reject", { success: "Order rejected", invalidate: INV }),
    allocate: orders.useAction<{ strategy: "fefo" }>("allocate", { success: "Batches allocated (FEFO)", invalidate: INV }),
    setStatus: orders.useAction<{ status: "processing" | "packed"; note?: string }>("status", { success: "Order status updated" }),
    cancellation: orders.useAction<{ decision: "approve" | "decline"; reason?: string }>("cancellation", { success: "Cancellation request handled", invalidate: INV }),
    invoice: orders.useAction<undefined, { id: string; number: string }>("invoice", { success: "Invoice generated", invalidate: ["invoices"] }),
  }
}

export function useSaveAllocations(orderId: string) {
  return useApiMutation(
    (body: { items: { orderItemId: string; allocations: { batchId: string; quantity: number }[] }[] }) => api.put<Order>(`/company/orders/${orderId}/allocations`, body),
    { success: "Allocation saved", invalidate: ["orders", "batches"] },
  )
}

export const downloadInvoicePdf = (invoiceId: string, number: string) => api.download(`/company/invoices/${invoiceId}/pdf`, undefined, `${number}.pdf`)
