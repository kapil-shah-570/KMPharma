"use client"

import { useState } from "react"
import { Check, Loader2, ShoppingCart } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { useAddToCart } from "@/features/cart/api"
import { LOCAL_CART_MAX_LINES, useCartMode, useLocalCart } from "@/features/cart/local-cart"
import { useCartUI } from "@/features/cart/store"
import { cn } from "@/lib/utils"
import type { MarketplaceProduct } from "@/types/domain"
import { QuantityInput } from "./quantity-input"
import { usePurchaseGuard } from "./purchase-guard"

/**
 * Add to cart for every product.
 *  - Verified buyers: goes straight into the server cart, which prices it.
 *  - Guests and organizations awaiting verification: goes into the guest cart; it moves into the priced server
 *    cart automatically after sign-in / verification.
 *  - Products the buyer's license can't cover, out-of-stock items and blocked accounts stay disabled with the reason.
 */
export function AddToCart({
  product, variantId, quantity: controlledQty, onQuantityChange, compact, className,
}: {
  product: MarketplaceProduct
  variantId?: string
  quantity?: number
  onQuantityChange?: (q: number) => void
  compact?: boolean
  className?: string
}) {
  const { mode, reason } = useCartMode()
  const guard = usePurchaseGuard(product)
  const add = useAddToCart()
  const addLocal = useLocalCart((s) => s.add)
  const inLocal = useLocalCart((s) => s.items.some((i) => i.productId === product.id && (i.variantId ?? "") === (variantId ?? "")))
  const openCart = useCartUI((s) => s.setOpen)
  const [localQty, setLocalQty] = useState(product.minOrderQty)
  const qty = controlledQty ?? localQty
  const setQty = onQuantityChange ?? setLocalQty
  const size = compact ? "sm" : "default"

  const guestBlocked = mode === "guest" && product.availability === "out_of_stock"
  if (mode === "loading") return <Button variant="outline" disabled className={cn("w-full", className)} size={size}><Loader2 className="animate-spin" /></Button>
  if ((mode !== "guest" && !guard.ok) || guestBlocked) {
    const message = guestBlocked ? "Out of stock" : !guard.ok ? guard.message : ""
    return <Button variant="outline" disabled className={cn("w-full", className)} size={size} title={message}><span className="truncate">{message}</span></Button>
  }

  function onAdd() {
    if (mode === "server") return add.mutate({ productId: product.id, variantId, quantity: qty, productName: product.name })
    if (!addLocal(product, qty, variantId)) return toast.error(`Your cart can hold up to ${LOCAL_CART_MAX_LINES} products.`)
    toast.success(`${product.name} added to cart`, {
      description: reason === "verification" ? "Prices are calculated once your organization is verified." : "Sign in to see your wholesale prices and total.",
      action: { label: "View cart", onClick: () => openCart(true) },
    })
  }

  return (
    <div className={cn("flex gap-2", compact ? "flex-row" : "flex-col sm:flex-row", className)}>
      <QuantityInput value={qty} onChange={setQty} min={product.minOrderQty} max={product.maxOrderQty} size={compact ? "sm" : "md"} />
      <Button className="min-w-0 flex-1" size={size} disabled={add.isPending || qty < product.minOrderQty} onClick={onAdd}>
        {add.isPending ? <Loader2 className="animate-spin" /> : inLocal ? <Check /> : <ShoppingCart />}
        {compact ? (inLocal ? "Add more" : "Add") : inLocal ? "Add more to cart" : "Add to cart"}
      </Button>
    </div>
  )
}
