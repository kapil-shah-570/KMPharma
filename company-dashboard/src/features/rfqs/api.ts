"use client"

import { api } from "@/lib/api/client"
import { createResource, useApiMutation, useApiQuery } from "@/lib/api/resource"
import type { NegotiationMessage, Order, Quotation, RFQ } from "@/types/domain"

export const rfqs = createResource<RFQ>("rfqs", "/company/rfqs")

export interface QuotationInput {
  items: { rfqItemId: string; productId: string; unitPrice: number; quantity: number; minQty: number; taxRate: number; leadTimeDays: number; notes?: string }[]
  validUntil: string
  deliveryDays: number
  paymentTerms: string
  commercialTerms?: string
}

export function useQuotations(rfqId: string) {
  return useApiQuery<Quotation[]>(["rfqs", rfqId, "quotations"], `/company/rfqs/${rfqId}/quotations`)
}

export function useSubmitQuotation(rfqId: string) {
  return useApiMutation((body: QuotationInput) => api.post<Quotation>(`/company/rfqs/${rfqId}/quotations`, body), {
    success: "Quotation submitted to buyer",
    invalidate: ["rfqs"],
  })
}

export function useNegotiation(rfqId: string) {
  return useApiQuery<NegotiationMessage[]>(["rfqs", rfqId, "negotiation"], `/company/rfqs/${rfqId}/negotiation`, undefined, { refetchInterval: 30_000 })
}

export function usePostNegotiation(rfqId: string) {
  return useApiMutation((body: { message: string }) => api.post<NegotiationMessage>(`/company/rfqs/${rfqId}/negotiation`, body), { invalidate: ["rfqs"] })
}

export function useRfqActions() {
  return {
    decline: rfqs.useAction<{ reason: string }>("decline", { success: "RFQ declined" }),
    withdraw: rfqs.useAction("withdraw-quotation", { success: "Quotation withdrawn" }),
    acceptPo: rfqs.useAction<{ poNumber?: string }, Order>("accept-po", { success: "Purchase order accepted. Order created.", invalidate: ["orders"] }),
  }
}
