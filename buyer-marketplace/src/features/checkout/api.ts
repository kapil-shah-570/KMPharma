"use client"

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import { api } from "@/lib/api/client"
import { errorMessage } from "@/lib/api/errors"
import type { CheckoutResult, CheckoutSession } from "@/types/domain"

/**
 * Checkout flow (all totals are backend-calculated):
 * 1. POST /buyer/checkout → session; backend re-prices the cart and reserves stock until reservedUntil.
 * 2. PATCH /buyer/checkout/:id → branch/address/shipping/notes; returns re-priced session.
 * 3. POST /buyer/checkout/:id/place → creates one PO + per-supplier sub-orders (or routes to approval / payment).
 */
export function useStartCheckout() {
  return useMutation({
    mutationFn: (body: { branchId?: string; itemIds?: string[] }) => api.post<CheckoutSession>("/buyer/checkout", body),
    onError: (e) => toast.error(errorMessage(e)),
  })
}

export function useCheckoutSession(id?: string) {
  return useQuery({
    queryKey: ["checkout", id],
    queryFn: () => api.get<CheckoutSession>(`/buyer/checkout/${id}`),
    enabled: !!id,
    refetchOnWindowFocus: true,
  })
}

export function useUpdateCheckout(id: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: { branchId?: string; addressId?: string; shipping?: { supplierId: string; optionId: string }[]; notes?: { supplierId: string; notes: string }[] }) =>
      api.patch<CheckoutSession>(`/buyer/checkout/${id}`, body),
    onSuccess: (s) => qc.setQueryData(["checkout", id], s),
    onError: (e) => toast.error(errorMessage(e)),
  })
}

export function usePlaceOrder(id: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: { paymentMethod: string; provider?: string; useCreditFor: string[]; poReference?: string; acceptTerms: true }) =>
      api.post<CheckoutResult>(`/buyer/checkout/${id}/place`, body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["cart"] })
      qc.invalidateQueries({ queryKey: ["orders"] })
      qc.invalidateQueries({ queryKey: ["purchase-orders"] })
    },
    onError: (e) => {
      toast.error(errorMessage(e))
      qc.invalidateQueries({ queryKey: ["checkout", id] })
    },
  })
}

export function useCancelCheckout() {
  return useMutation({ mutationFn: (id: string) => api.post(`/buyer/checkout/${id}/cancel`) })
}
