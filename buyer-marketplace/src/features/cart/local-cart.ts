"use client"

import { create } from "zustand"
import { createJSONStorage, persist } from "zustand/middleware"
import { PERMISSIONS } from "@/lib/permissions"
import { useAuthStore, useCan } from "@/stores/auth-store"
import type { MarketplaceProduct } from "@/types/domain"

/**
 * Guest cart: lets anyone (signed out, or signed in while the organization is still being verified) collect
 * products from every supplier into one cart. It only holds product ids + quantities + display info. It never
 * holds prices: prices, discounts, tax and eligibility are calculated by the server once the items move into
 * the buyer's server cart after sign-in/verification (see GuestCartSync).
 */
export interface LocalCartItem {
  productId: string
  variantId?: string
  quantity: number
  name: string
  slug: string
  imageUrl?: string
  detail: string
  supplier: { id: string; name: string; slug: string; verified: boolean }
  minOrderQty: number
  maxOrderQty?: number
}

export const LOCAL_CART_MAX_LINES = 100
const MAX_QTY = 100_000
const same = (a: { productId: string; variantId?: string }, b: { productId: string; variantId?: string }) => a.productId === b.productId && (a.variantId ?? "") === (b.variantId ?? "")
const clampQty = (q: number, i: Pick<LocalCartItem, "minOrderQty" | "maxOrderQty">) => Math.max(i.minOrderQty, Math.min(i.maxOrderQty ?? MAX_QTY, Math.floor(q) || i.minOrderQty))

interface LocalCartState {
  items: LocalCartItem[]
  add: (p: MarketplaceProduct, quantity: number, variantId?: string) => boolean
  setQuantity: (productId: string, variantId: string | undefined, quantity: number) => void
  remove: (productId: string, variantId?: string) => void
  clear: () => void
}

export const useLocalCart = create<LocalCartState>()(
  persist(
    (set, get) => ({
      items: [],
      add: (p, quantity, variantId) => {
        const items = get().items
        const existing = items.find((i) => same(i, { productId: p.id, variantId }))
        if (existing) {
          set({ items: items.map((i) => (i === existing ? { ...i, quantity: clampQty(i.quantity + quantity, i) } : i)) })
          return true
        }
        if (items.length >= LOCAL_CART_MAX_LINES) return false
        const variant = p.variants.find((v) => v.id === variantId)
        const item: LocalCartItem = {
          productId: p.id,
          variantId,
          quantity: 0,
          name: p.name,
          slug: p.slug,
          imageUrl: p.images[0]?.url,
          detail: [p.strength, p.dosageForm, variant?.packageSize ?? p.packageSize].filter(Boolean).join(" · "),
          supplier: { id: p.supplier.id, name: p.supplier.name, slug: p.supplier.slug, verified: p.supplier.verified },
          minOrderQty: variant?.minOrderQty ?? p.minOrderQty ?? 1,
          maxOrderQty: p.maxOrderQty,
        }
        item.quantity = clampQty(quantity, item)
        set({ items: [...items, item] })
        return true
      },
      setQuantity: (productId, variantId, quantity) =>
        set({ items: get().items.map((i) => (same(i, { productId, variantId }) ? { ...i, quantity: clampQty(quantity, i) } : i)) }),
      remove: (productId, variantId) => set({ items: get().items.filter((i) => !same(i, { productId, variantId })) }),
      clear: () => set({ items: [] }),
    }),
    { name: "kmp-guest-cart", version: 1, storage: createJSONStorage(() => localStorage), partialize: (s) => ({ items: s.items }) },
  ),
)

/** Groups guest-cart lines by supplier (one pass, insertion order kept). */
export function groupBySupplier(items: LocalCartItem[]) {
  const map = new Map<string, { supplier: LocalCartItem["supplier"]; items: LocalCartItem[] }>()
  for (const i of items) {
    const g = map.get(i.supplier.id)
    if (g) g.items.push(i)
    else map.set(i.supplier.id, { supplier: i.supplier, items: [i] })
  }
  return [...map.values()]
}

/**
 * Which cart the buyer is using right now:
 *  - "server": signed in, organization verified, allowed to purchase → priced server cart.
 *  - "guest":  signed out, or organization not verified yet → local guest cart (no prices).
 *  - "blocked": suspended / no purchase permission.  - "loading": session still being restored.
 */
export type CartMode = "server" | "guest" | "blocked" | "loading"
export function useCartMode(): { mode: CartMode; reason: "signin" | "verification" | null } {
  const { status, organization } = useAuthStore()
  const can = useCan()
  if (status === "idle" || status === "loading") return { mode: "loading", reason: null }
  if (status !== "authenticated") return { mode: "guest", reason: "signin" }
  if (organization?.status === "suspended") return { mode: "blocked", reason: null }
  if (organization?.status !== "verified") return { mode: "guest", reason: "verification" }
  if (!can(PERMISSIONS.purchase)) return { mode: "blocked", reason: null }
  return { mode: "server", reason: null }
}
