"use client"

import { api } from "@/lib/api/client"
import { createResource, useApiMutation, useApiQuery } from "@/lib/api/resource"
import type { AdminProduct, BuyerType, Category, DuplicateCandidate, MasterItem, ProductChange } from "@/types/domain"

export const products = createResource<AdminProduct>("products", "/admin/products")
export const categories = createResource<Category>("categories", "/admin/catalog/categories")

export const MASTER_KINDS = {
  generics: { label: "Generic names", path: "/admin/catalog/generics" },
  brands: { label: "Brands", path: "/admin/catalog/brands" },
  "dosage-forms": { label: "Dosage forms", path: "/admin/catalog/dosage-forms" },
  strengths: { label: "Strength classifications", path: "/admin/catalog/strength-units" },
  attributes: { label: "Product attributes", path: "/admin/catalog/attributes" },
} as const
export type MasterKind = keyof typeof MASTER_KINDS
export const masterResource = (k: MasterKind) => createResource<MasterItem>(`catalog-${k}`, MASTER_KINDS[k].path)

export function useProductModeration() {
  const inv = ["analytics", "compliance"]
  return {
    approve: products.useAction<{ notes?: string }>("approve", { success: "Product approved and published", invalidate: inv }),
    reject: products.useAction<{ reason: string }>("reject", { success: "Product rejected", invalidate: inv }),
    suspend: products.useAction<{ reason: string }>("suspend", { success: "Product suspended and hidden from buyers", invalidate: inv }),
    reinstate: products.useAction<{ reason: string }>("reinstate", { success: "Product reinstated", invalidate: inv }),
    restrict: products.useAction<{ reason: string; allowedBuyerTypes: BuyerType[] }>("restrict", { success: "Restriction applied", invalidate: inv }),
    unrestrict: products.useAction<{ reason: string }>("unrestrict", { success: "Restriction removed", invalidate: inv }),
    verifyRegistration: products.useAction<{ method: string; reference: string; expiresAt?: string }>("verify-registration", { success: "Registration verified", invalidate: inv }),
    invalidateRegistration: products.useAction<{ reason: string }>("invalidate-registration", { success: "Registration marked invalid; product suspended", invalidate: inv }),
    linkMaster: products.useAction<{ genericId?: string; brandId?: string; categoryId?: string }>("link-master", { success: "Catalogue links updated" }),
  }
}

export function useVariantControl(productId: string) {
  return useApiMutation((b: { variantId: string; action: "suspend" | "reinstate"; reason: string }) => api.post(`/admin/products/${productId}/variants/${b.variantId}/${b.action}`, { reason: b.reason }), { success: "Variant updated", invalidate: ["products"] })
}

export function useImageReview(productId: string) {
  return useApiMutation((b: { imageId: string; decision: "approved" | "rejected"; reason?: string }) => api.post(`/admin/products/${productId}/images/${b.imageId}/review`, b), { invalidate: ["products"] })
}

export const useProductHistory = (id: string) => useApiQuery<ProductChange[]>(["products", id, "history"], `/admin/products/${id}/history`)
export const useProductDuplicates = (id: string) => useApiQuery<DuplicateCandidate[]>(["products", id, "duplicates"], `/admin/products/${id}/duplicates`)

export interface DuplicateCluster { id: string; key: string; score: number; products: DuplicateCandidate["product"][]; status: "open" | "dismissed" | "merged" }
export const duplicateClusters = createResource<DuplicateCluster>("duplicates", "/admin/products/duplicate-clusters")
