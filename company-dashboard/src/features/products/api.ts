"use client"

import { useQuery } from "@tanstack/react-query"
import { api } from "@/lib/api/client"
import { createResource } from "@/lib/api/resource"
import type { Category, Product } from "@/types/domain"
import type { ProductInput } from "./schema"

export const products = createResource<Product, ProductInput, Partial<ProductInput>>("products", "/company/products")

export function useCategories() {
  return useQuery({ queryKey: ["categories"], queryFn: () => api.get<Category[]>("/catalog/categories"), staleTime: 10 * 60_000 })
}

/** Lightweight product picker search used across pricing, promotions, contracts, quotations. */
export function useProductOptions(search: string) {
  return useQuery({
    queryKey: ["products", "options", search],
    queryFn: () => api.list<Pick<Product, "id" | "name" | "sku" | "wholesalePrice" | "strength" | "dosageForm">>("/company/products", { search, limit: 20, fields: "id,name,sku,wholesalePrice,strength,dosageForm" }),
  })
}

export interface ImportJob {
  id: string
  status: "queued" | "processing" | "completed" | "failed"
  totalRows: number
  processedRows: number
  created: number
  updated: number
  failed: number
  errors: { row: number; field?: string; message: string }[]
}

export const importApi = {
  start: (fileId: string, mode: "create" | "upsert", submitForApproval: boolean) =>
    api.post<ImportJob>("/company/products/import", { fileId, mode, submitForApproval }),
  status: (id: string) => api.get<ImportJob>(`/company/products/import/${id}`),
  template: () => api.download("/company/products/import/template", { format: "xlsx" }, "product-import-template.xlsx"),
}
