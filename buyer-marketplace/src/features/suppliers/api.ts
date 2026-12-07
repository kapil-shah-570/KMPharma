import { api } from "@/lib/api/client"
import { createResource, useApiMutation, useApiQuery } from "@/lib/api/resource"
import type { Supplier } from "@/types/domain"

export interface MySupplier extends Supplier {
  stats: { orders: number; spend: number; lastOrderAt?: string; onTimeRate?: number }
}
export const mySuppliers = createResource<MySupplier>("favourites", "/buyer/suppliers")

export const useSupplierHistory = (supplierId?: string) =>
  useApiQuery<{ orders: { id: string; number: string; placedAt: string; total: number; status: string }[]; topProducts: { name: string; qty: number; spend: number }[] }>(
    ["favourites", "history", supplierId], `/buyer/suppliers/${supplierId}/history`, undefined, { enabled: !!supplierId })

export function useSetPreferred() {
  return useApiMutation((b: { supplierId: string; preferred: boolean }) => (b.preferred ? api.post(`/buyer/suppliers/${b.supplierId}/preferred`) : api.delete(`/buyer/suppliers/${b.supplierId}/preferred`)), {
    success: "Preferred suppliers updated",
    invalidate: ["favourites", "marketplace"],
  })
}
