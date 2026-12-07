import { createResource, useApiQuery } from "@/lib/api/resource"
import type { Contract } from "@/types/domain"
import type { ContractInput } from "./schema"

export const contracts = createResource<Contract, ContractInput>("contracts", "/company/contracts")

export interface ContractFulfilment {
  orderedValue: number
  orderedQty: number
  commitment?: { type: "value" | "quantity"; amount: number }
  progressPct: number
  byProduct: { productId: string; productName: string; contractPrice: number; orderedQty: number; orderedValue: number; minQty?: number }[]
  monthly: { month: string; value: number }[]
  orders: { id: string; number: string; placedAt: string; total: number; status: string }[]
}

export function useContractFulfilment(id: string) {
  return useApiQuery<ContractFulfilment>(["contracts", id, "fulfilment"], `/company/contracts/${id}/fulfilment`)
}
