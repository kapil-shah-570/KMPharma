"use client"

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import { api } from "@/lib/api/client"
import { errorMessage } from "@/lib/api/errors"
import { useAuthStore } from "@/stores/auth-store"
import type { ListParams, Paginated } from "@/types/api"
import type { Category, HomeContent, MarketplaceProduct, PriceQuote, SearchFacets, Supplier } from "@/types/domain"

/**
 * Public catalog endpoints. The backend tailors every response to the viewer:
 * prices are omitted unless the viewer is a verified buyer eligible for that product,
 * and restricted products are flagged as not purchasable.
 * Query keys include the auth status so cached guest responses are never shown to a logged-in buyer.
 */
function useViewerKey() {
  const status = useAuthStore((s) => s.status)
  const orgId = useAuthStore((s) => s.organization?.id)
  return status === "authenticated" ? `org:${orgId}` : status === "idle" || status === "loading" ? "pending" : "guest"
}

const clean = (p?: object) => (p ? Object.fromEntries(Object.entries(p).filter(([, v]) => v !== undefined && v !== "" && v !== "all")) : undefined)

export function useHome() {
  const viewer = useViewerKey()
  return useQuery({ queryKey: ["marketplace", "home", viewer], queryFn: () => api.get<HomeContent>("/marketplace/home"), enabled: viewer !== "pending" })
}

export function useCategories() {
  return useQuery({ queryKey: ["marketplace", "categories"], queryFn: () => api.get<Category[]>("/marketplace/categories"), staleTime: 10 * 60_000 })
}

export interface SearchResult extends Paginated<MarketplaceProduct> {
  facets?: SearchFacets
}

export function useProductSearch(params: ListParams) {
  const viewer = useViewerKey()
  const p = clean(params)
  return useQuery({
    queryKey: ["marketplace", "search", viewer, p],
    queryFn: async (): Promise<SearchResult> => {
      const res = await api.get<{ items: MarketplaceProduct[]; meta: SearchResult["meta"]; facets: SearchFacets }>("/marketplace/products", { params: p })
      return res
    },
    placeholderData: keepPreviousData,
    enabled: viewer !== "pending",
  })
}

export function useSearchSuggestions(q: string, field: string) {
  return useQuery({
    queryKey: ["marketplace", "suggest", field, q],
    // signal: a newer keystroke cancels the in-flight request instead of racing it.
    queryFn: ({ signal }) => api.get<{ products: { slug: string; name: string; genericName: string; manufacturer: string }[]; generics: string[]; brands: string[]; manufacturers: string[]; categories: Category[] }>("/marketplace/suggest", { params: { q: q.trim(), field }, signal }),
    // Suggest from the very first character; keep the last suggestions on screen while the next ones load.
    enabled: q.trim().length >= 1,
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  })
}

export function useProduct(slug: string) {
  const viewer = useViewerKey()
  return useQuery({ queryKey: ["marketplace", "product", viewer, slug], queryFn: () => api.get<MarketplaceProduct>(`/marketplace/products/${slug}`), enabled: viewer !== "pending" })
}

/** Equivalent listings (same generic, strength, dosage form) from other verified suppliers. */
export function useEquivalents(slug: string, params?: { sort?: string }) {
  const viewer = useViewerKey()
  return useQuery({
    queryKey: ["marketplace", "equivalents", viewer, slug, params],
    queryFn: () => api.list<MarketplaceProduct>(`/marketplace/products/${slug}/equivalents`, { limit: 20, ...params }),
    enabled: viewer !== "pending",
  })
}

/** Server-calculated price for a quantity. Never compute prices client-side. */
export function usePriceQuote(productId: string | undefined, quantity: number, variantId?: string, enabled = true) {
  return useQuery({
    queryKey: ["price-quote", productId, variantId, quantity],
    queryFn: () => api.post<PriceQuote>("/buyer/pricing/quote", { productId, variantId, quantity }),
    enabled: enabled && !!productId && quantity > 0,
    placeholderData: keepPreviousData,
    staleTime: 15_000,
  })
}

export function useSuppliers(params: ListParams) {
  const viewer = useViewerKey()
  const p = clean(params)
  return useQuery({ queryKey: ["marketplace", "suppliers", viewer, p], queryFn: () => api.list<Supplier>("/marketplace/suppliers", p), placeholderData: keepPreviousData, enabled: viewer !== "pending" })
}

export function useSupplier(slug: string) {
  const viewer = useViewerKey()
  return useQuery({ queryKey: ["marketplace", "supplier", viewer, slug], queryFn: () => api.get<Supplier>(`/marketplace/suppliers/${slug}`), enabled: viewer !== "pending" })
}

export function useToggleFavourite(kind: "products" | "suppliers") {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, favourite }: { id: string; favourite: boolean }) =>
      favourite ? api.post(`/buyer/favourites/${kind}`, { id }) : api.delete(`/buyer/favourites/${kind}/${id}`),
    onSuccess: (_d, v) => {
      toast.success(v.favourite ? "Saved to favourites" : "Removed from favourites")
      qc.invalidateQueries({ queryKey: ["marketplace"] })
      qc.invalidateQueries({ queryKey: ["favourites"] })
    },
    onError: (e) => toast.error(errorMessage(e)),
  })
}
