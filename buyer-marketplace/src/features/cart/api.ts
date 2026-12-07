"use client"

import { useEffect, useRef } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import { api } from "@/lib/api/client"
import { errorMessage } from "@/lib/api/errors"
import { useCartUI } from "./store"
import { useCartMode, useLocalCart } from "./local-cart"
import type { Cart } from "@/types/domain"

/**
 * The cart lives on the server, scoped to the buyer organization (shared across devices/users
 * with purchase permission). Every mutation returns the full re-priced, re-validated cart.
 */
export const CART_KEY = ["cart"] as const

export function useCart() {
  const { mode } = useCartMode()
  return useQuery({ queryKey: CART_KEY, queryFn: () => api.get<Cart>("/buyer/cart"), enabled: mode === "server", staleTime: 10_000 })
}

function useCartMutation<TVars>(fn: (v: TVars) => Promise<Cart>, success?: string | ((v: TVars) => string)) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: fn,
    onSuccess: (cart, v) => {
      qc.setQueryData(CART_KEY, cart)
      const msg = typeof success === "function" ? success(v) : success
      if (msg) toast.success(msg)
    },
    onError: (e) => {
      toast.error(errorMessage(e))
      qc.invalidateQueries({ queryKey: CART_KEY })
    },
  })
}

export function useAddToCart() {
  const open = useCartUI((s) => s.setOpen)
  const m = useCartMutation((v: { productId: string; variantId?: string; quantity: number; productName?: string }) =>
    api.post<Cart>("/buyer/cart/items", { productId: v.productId, variantId: v.variantId, quantity: v.quantity }),
  )
  return {
    ...m,
    mutate: (v: Parameters<typeof m.mutate>[0]) =>
      m.mutate(v, {
        onSuccess: () => {
          toast.success(`${v.productName ?? "Item"} added to cart`, { action: { label: "View cart", onClick: () => open(true) } })
        },
      }),
  }
}

export function useUpdateCartItem() {
  return useCartMutation((v: { itemId: string; quantity: number }) => api.patch<Cart>(`/buyer/cart/items/${v.itemId}`, { quantity: v.quantity }))
}

export function useRemoveCartItem() {
  return useCartMutation((itemId: string) => api.delete<Cart>(`/buyer/cart/items/${itemId}`), "Removed from cart")
}

export function useClearCart() {
  return useCartMutation(() => api.delete<Cart>("/buyer/cart"), "Cart cleared")
}

/** Adds many lines at once (repeat order, reorder suggestions, RFQ). */
export function useBulkAddToCart() {
  const open = useCartUI((s) => s.setOpen)
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (items: { productId: string; variantId?: string; quantity: number }[]) => api.post<Cart & { skipped?: { productId: string; reason: string }[] }>("/buyer/cart/items/bulk", { items }),
    onSuccess: (cart) => {
      qc.setQueryData(CART_KEY, cart)
      const skipped = cart.skipped?.length ?? 0
      toast.success(skipped ? `Added to cart. ${skipped} item(s) were unavailable and skipped.` : "Added to cart", { action: { label: "View cart", onClick: () => open(true) } })
    },
    onError: (e) => toast.error(errorMessage(e)),
  })
}

/**
 * Moves the guest cart into the buyer's server cart as soon as they can purchase (after sign-in, or once the
 * organization is verified). The server then prices every line; the guest copy is cleared only on success.
 */
export function useGuestCartSync() {
  const { mode } = useCartMode()
  const items = useLocalCart((s) => s.items)
  const clearLocal = useLocalCart((s) => s.clear)
  const qc = useQueryClient()
  const open = useCartUI((s) => s.setOpen)
  const running = useRef(false)

  useEffect(() => {
    if (mode !== "server" || !items.length || running.current) return
    running.current = true
    const lines = items.map((i) => ({ productId: i.productId, variantId: i.variantId, quantity: i.quantity }))
    api.post<Cart & { skipped?: { productId: string; reason: string }[] }>("/buyer/cart/items/bulk", { items: lines })
      .then((cart) => {
        clearLocal()
        qc.setQueryData(CART_KEY, cart)
        const skipped = cart.skipped?.length ?? 0
        toast.success(`${lines.length - skipped} item(s) from your guest cart were added. Prices are now calculated for your account.`, {
          description: skipped ? `${skipped} item(s) are no longer available and were skipped.` : undefined,
          action: { label: "View cart", onClick: () => open(true) },
        })
      })
      .catch((e) => toast.error(`Couldn't move your guest cart: ${errorMessage(e)}`))
      .finally(() => { running.current = false })
  }, [mode, items, clearLocal, qc, open])
}
