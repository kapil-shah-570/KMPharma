import { api } from "@/lib/api/client"
import { createResource, useApiMutation, useApiQuery } from "@/lib/api/resource"
import type { NegotiationMessage, PurchaseOrder, Quotation, RFQ } from "@/types/domain"

export interface RFQInput {
  title: string
  branchId: string
  items: { productId?: string; productName: string; genericName?: string; strength?: string; dosageForm?: string; quantity: number; unit: string; notes?: string }[]
  deliveryLocation: string
  requiredBy?: string
  expiresAt: string
  deliveryRequirements?: string
  paymentTermsPreferred?: string
  supplierIds: string[]
  openToAllVerified: boolean
  attachmentIds: string[]
  publish: boolean
}

export const rfqs = createResource<RFQ, RFQInput>("rfqs", "/buyer/rfqs")

export const useQuotations = (rfqId: string) => useApiQuery<Quotation[]>(["rfqs", rfqId, "quotations"], `/buyer/rfqs/${rfqId}/quotations`, undefined, { refetchInterval: 60_000 })
export const useNegotiation = (rfqId: string, supplierId?: string) =>
  useApiQuery<NegotiationMessage[]>(["rfqs", rfqId, "negotiation", supplierId], `/buyer/rfqs/${rfqId}/negotiation`, { supplierId }, { enabled: !!supplierId, refetchInterval: 30_000 })

export function useRfqActions(rfqId: string) {
  const inv = ["rfqs", "purchase-orders"]
  return {
    message: useApiMutation((b: { supplierId: string; message: string }) => api.post(`/buyer/rfqs/${rfqId}/negotiation`, b), { invalidate: ["rfqs"] }),
    counter: useApiMutation((b: { quotationId: string; items: { rfqItemId: string; unitPrice: number }[]; message: string }) => api.post(`/buyer/rfqs/${rfqId}/quotations/${b.quotationId}/counter`, b), { success: "Counteroffer sent", invalidate: inv }),
    accept: useApiMutation((b: { quotationId: string }) => api.post<{ purchaseOrder: PurchaseOrder }>(`/buyer/rfqs/${rfqId}/quotations/${b.quotationId}/accept`), { success: "Quotation accepted. Purchase order created.", invalidate: inv }),
    reject: useApiMutation((b: { quotationId: string; reason: string }) => api.post(`/buyer/rfqs/${rfqId}/quotations/${b.quotationId}/reject`, { reason: b.reason }), { success: "Quotation rejected", invalidate: inv }),
    publish: rfqs.useAction("publish", { success: "RFQ sent to suppliers" }),
    cancel: rfqs.useAction<{ reason: string }>("cancel", { success: "RFQ cancelled" }),
  }
}
