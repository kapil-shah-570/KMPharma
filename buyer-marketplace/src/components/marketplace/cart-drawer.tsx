"use client"

import Link from "next/link"
import { AlertTriangle, ArrowRight, Loader2, ShoppingCart, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Skeleton } from "@/components/ui/skeleton"
import { EmptyState, ErrorState } from "@/components/common/states"
import { useCart, useGuestCartSync, useRemoveCartItem, useUpdateCartItem } from "@/features/cart/api"
import { useCartMode, useLocalCart } from "@/features/cart/local-cart"
import { useCartUI } from "@/features/cart/store"
import { money } from "@/lib/format"
import type { Cart } from "@/types/domain"
import { GuestCartLines, GuestCartSummary } from "./guest-cart"
import { ProductImage } from "./product-image"
import { QuantityInput } from "./quantity-input"
import { VerifiedBadge } from "./verified-badge"

/** Number of products in whichever cart the buyer is using (server or guest). */
export function useCartCount() {
  const { mode } = useCartMode()
  const cart = useCart()
  const local = useLocalCart((s) => s.items.length)
  return mode === "server" ? (cart.data?.itemCount ?? 0) : mode === "guest" ? local : 0
}

function CartTotals({ c }: { c: Cart }) {
  return (
    <dl className="space-y-1.5 text-sm">
      <div className="flex justify-between"><dt className="text-muted-foreground">Subtotal ({c.itemCount} product{c.itemCount === 1 ? "" : "s"})</dt><dd className="tabular-nums">{money(c.totals.subtotal, c.currency)}</dd></div>
      {c.totals.discount > 0 && <div className="flex justify-between"><dt className="text-muted-foreground">Discounts</dt><dd className="tabular-nums text-emerald-700 dark:text-emerald-400">−{money(c.totals.discount, c.currency)}</dd></div>}
      <div className="flex justify-between"><dt className="text-muted-foreground">Tax</dt><dd className="tabular-nums">{money(c.totals.tax, c.currency)}</dd></div>
      <div className="flex justify-between"><dt className="text-muted-foreground">Shipping</dt><dd className="text-xs text-muted-foreground">At checkout</dd></div>
      <div className="flex items-baseline justify-between border-t border-border/70 pt-2 text-base font-semibold"><dt>Estimated total</dt><dd className="tabular-nums">{money(c.totals.total, c.currency)}</dd></div>
    </dl>
  )
}

function ServerCart({ close }: { close: () => void }) {
  const cart = useCart()
  const update = useUpdateCartItem()
  const remove = useRemoveCartItem()
  const c = cart.data
  return (
    <>
      <ScrollArea className="min-h-0 flex-1">
        <div className="space-y-4 p-4">
          {cart.isPending && <><Skeleton className="h-28 rounded-xl" /><Skeleton className="h-28 rounded-xl" /></>}
          {cart.error && <ErrorState error={cart.error} onRetry={() => cart.refetch()} />}
          {c && c.groups.length === 0 && <EmptyCart close={close} />}
          {c?.groups.map((g) => (
            <div key={g.supplier.id} className="overflow-hidden rounded-xl border border-border/70 bg-card shadow-[var(--shadow-card)]">
              <div className="flex items-center justify-between gap-2 border-b border-border/70 bg-muted/40 px-4 py-2.5">
                <p className="flex min-w-0 items-center gap-1.5 text-sm font-semibold"><span className="truncate">{g.supplier.name}</span> <VerifiedBadge verified={g.supplier.verified} label={false} /></p>
                <span className="shrink-0 text-sm font-semibold tabular-nums">{money(g.total, c.currency)}</span>
              </div>
              {!g.meetsMinimum && g.minOrderValue && <p className="flex items-center gap-1.5 bg-amber-50 px-4 py-1.5 text-xs text-amber-900 dark:bg-amber-500/10 dark:text-amber-200"><AlertTriangle className="size-3.5" /> Minimum order {money(g.minOrderValue, c.currency)} for this supplier</p>}
              <ul className="divide-y divide-border/70">
                {g.items.map((i) => (
                  <li key={i.id} className="grid grid-cols-[auto_minmax(0,1fr)] gap-3 p-3">
                    <span className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-brand-50 ring-1 ring-brand-100 dark:bg-accent dark:ring-border">
                      <ProductImage src={i.product.imageUrl} name={i.product.name} imgClassName="p-1" />
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-start justify-between gap-2">
                        <Link href={`/products/${i.product.slug}`} onClick={close} className="line-clamp-2 text-sm font-medium hover:underline">{i.product.name}{i.variantName ? ` · ${i.variantName}` : ""}</Link>
                        <Button variant="ghost" size="icon" className="-mr-1 -mt-1 size-7 shrink-0 text-muted-foreground hover:text-destructive" aria-label={`Remove ${i.product.name}`} disabled={remove.isPending} onClick={() => remove.mutate(i.id)}><Trash2 className="size-3.5" /></Button>
                      </div>
                      <p className="text-xs text-muted-foreground">{money(i.unitPrice, c.currency)} / unit{i.freeQty ? ` · +${i.freeQty} free` : ""}</p>
                    </div>
                    <div className="col-span-2 flex items-center justify-between gap-2">
                      <QuantityInput size="sm" value={i.quantity} min={i.minOrderQty} max={i.maxOrderQty} disabled={update.isPending} onChange={(q) => q !== i.quantity && q >= i.minOrderQty && update.mutate({ itemId: i.id, quantity: q })} />
                      <div className="text-right tabular-nums">
                        <p className="text-sm font-semibold">{money(i.total, c.currency)}</p>
                        {i.discount > 0 && <p className="text-xs text-emerald-700 dark:text-emerald-400">−{money(i.discount, c.currency)} saved</p>}
                      </div>
                    </div>
                    {i.issues.map((m) => <p key={m} className="col-span-2 text-xs text-destructive">{m}</p>)}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </ScrollArea>
      {c && c.groups.length > 0 && (
        <div className="space-y-3 border-t border-border/70 bg-card p-4">
          <CartTotals c={c} />
          {!c.validation.valid && <p className="flex items-center gap-1.5 text-xs text-amber-700"><AlertTriangle className="size-3.5" /> Resolve the highlighted items before checkout.</p>}
          <div className="grid grid-cols-2 gap-2">
            <Button asChild variant="outline" onClick={close}><Link href="/cart">View full cart</Link></Button>
            <Button asChild onClick={close}>
              <Link href="/checkout" aria-disabled={!c.validation.valid} className={!c.validation.valid ? "pointer-events-none opacity-50" : ""}>{update.isPending ? <Loader2 className="animate-spin" /> : null} Checkout <ArrowRight /></Link>
            </Button>
          </div>
        </div>
      )}
    </>
  )
}

function EmptyCart({ close }: { close: () => void }) {
  return <EmptyState icon={ShoppingCart} title="Your cart is empty" description="Add products from any verified supplier. Everything goes into one cart." action={<Button variant="outline" onClick={close} asChild><Link href="/search">Browse products</Link></Button>} />
}

export function CartDrawer() {
  const { open, setOpen } = useCartUI()
  const { mode } = useCartMode()
  const localCount = useLocalCart((s) => s.items.length)
  const cart = useCart()
  useGuestCartSync()
  const close = () => setOpen(false)

  const description = mode === "server"
    ? cart.data ? `${cart.data.itemCount} product(s) from ${cart.data.groups.length} supplier(s)` : "Your cart"
    : localCount ? `${localCount} product(s) · prices calculated after sign-in` : "Your cart"

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetContent className="flex w-full flex-col gap-0 p-0 sm:max-w-md">
        <SheetHeader className="border-b border-border/70 bg-card">
          <SheetTitle className="flex items-center gap-2"><ShoppingCart className="size-5 text-highlight" /> Your cart</SheetTitle>
          <SheetDescription>{description}</SheetDescription>
        </SheetHeader>
        {mode === "server" ? <ServerCart close={close} /> : mode === "guest" ? (
          localCount ? (
            <>
              <ScrollArea className="min-h-0 flex-1"><div className="p-4"><GuestCartLines onNavigate={close} /></div></ScrollArea>
              <div className="border-t border-border/70 bg-card p-4"><GuestCartSummary onNavigate={close} /></div>
            </>
          ) : <div className="p-4"><EmptyCart close={close} /></div>
        ) : mode === "blocked" ? (
          <p className="p-6 text-sm text-muted-foreground">Purchasing isn&apos;t available for your account. Contact your organization owner or support.</p>
        ) : <div className="p-4"><Skeleton className="h-28 rounded-xl" /></div>}
      </SheetContent>
    </Sheet>
  )
}
