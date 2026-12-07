"use client"

import { createResource } from "@/lib/api/resource"
import type { AdminReturn, Dispute, MasterOrder } from "@/types/domain"

export const orders = createResource<MasterOrder>("orders", "/admin/orders")
export const returns = createResource<AdminReturn>("returns", "/admin/returns")
export const disputes = createResource<Dispute>("disputes", "/admin/disputes")

/** Interventions require orders:intervene, a reason, step-up MFA (server-enforced), and are audit-logged. */
export function useOrderInterventions() {
  const inv = ["analytics", "finance"]
  return {
    hold: orders.useAction<{ reason: string }>("hold", { success: "Order placed on hold", invalidate: inv }),
    release: orders.useAction<{ reason: string }>("release", { success: "Hold released", invalidate: inv }),
    cancelSubOrder: orders.useAction<{ subOrderId: string; reason: string; refund: boolean }>("cancel-sub-order", { success: "Sub-order cancelled", invalidate: inv }),
    decideCancellation: orders.useAction<{ subOrderId: string; decision: "approve" | "decline"; reason: string }>("cancellation-decision", { success: "Cancellation decided", invalidate: inv }),
    addNote: orders.useAction<{ note: string }>("notes", { success: "Note added" }),
  }
}
