"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { Clock, Lock, LogIn, ShieldCheck, Trash2, UserPlus } from "lucide-react"
import { Button } from "@/components/ui/button"
import { groupBySupplier, useCartMode, useLocalCart } from "@/features/cart/local-cart"
import { num } from "@/lib/format"
import { cn } from "@/lib/utils"
import { ProductImage } from "./product-image"
import { QuantityInput } from "./quantity-input"
import { VerifiedBadge } from "./verified-badge"

/** Lines of the guest cart, grouped by supplier. Prices are deliberately not shown: the server calculates them. */
export function GuestCartLines({ onNavigate, roomy = false }: { onNavigate?: () => void; roomy?: boolean }) {
  const items = useLocalCart((s) => s.items)
  const setQuantity = useLocalCart((s) => s.setQuantity)
  const remove = useLocalCart((s) => s.remove)
  return (
    <div className="space-y-4">
      {groupBySupplier(items).map((g) => (
        <div key={g.supplier.id} className="overflow-hidden rounded-xl border border-border/70 bg-card shadow-[var(--shadow-card)]">
          <div className="flex items-center justify-between gap-2 border-b border-border/70 bg-muted/40 px-4 py-2.5">
            <Link href={`/suppliers/${g.supplier.slug}`} onClick={onNavigate} className="flex min-w-0 items-center gap-1.5 text-sm font-semibold hover:underline">
              <span className="truncate">{g.supplier.name}</span> <VerifiedBadge verified={g.supplier.verified} label={false} />
            </Link>
            <span className="shrink-0 text-xs text-muted-foreground">{g.items.length} product{g.items.length === 1 ? "" : "s"}</span>
          </div>
          <ul className="divide-y divide-border/70">
            {g.items.map((i) => (
              <li key={i.productId + (i.variantId ?? "")} className={cn("grid grid-cols-[auto_minmax(0,1fr)] gap-3 p-3", roomy && "sm:grid-cols-[auto_minmax(0,1fr)_auto_auto] sm:items-center sm:p-4")}>
                <span className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-brand-50 ring-1 ring-brand-100 dark:bg-accent dark:ring-border">
                  <ProductImage src={i.imageUrl} name={i.name} imgClassName="p-1" />
                </span>
                <div className="min-w-0">
                  <Link href={`/products/${i.slug}`} onClick={onNavigate} className="line-clamp-2 text-sm font-medium hover:underline">{i.name}</Link>
                  <p className="truncate text-xs text-muted-foreground">{i.detail} · MOQ {num(i.minOrderQty)}</p>
                  <p className="mt-0.5 inline-flex items-center gap-1 text-xs text-muted-foreground"><Lock className="size-3" /> Price calculated for your account</p>
                </div>
                <div className={cn("col-span-2 flex items-center justify-between gap-2", roomy && "sm:col-span-1")}>
                  <QuantityInput size="sm" value={i.quantity} min={i.minOrderQty} max={i.maxOrderQty} onChange={(q) => q >= i.minOrderQty && setQuantity(i.productId, i.variantId, q)} />
                  <Button variant="ghost" size="icon" className={cn("size-8 text-muted-foreground hover:text-destructive", roomy && "sm:hidden")} aria-label={`Remove ${i.name}`} onClick={() => remove(i.productId, i.variantId)}><Trash2 className="size-4" /></Button>
                </div>
                {roomy && <Button variant="ghost" size="icon" className="hidden text-muted-foreground hover:text-destructive sm:inline-flex" aria-label={`Remove ${i.name}`} onClick={() => remove(i.productId, i.variantId)}><Trash2 className="size-4" /></Button>}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  )
}

/** Summary + next step for the guest cart: sign in (or wait for verification) to get every price calculated. */
export function GuestCartSummary({ onNavigate }: { onNavigate?: () => void }) {
  const items = useLocalCart((s) => s.items)
  const clear = useLocalCart((s) => s.clear)
  const { reason } = useCartMode()
  const pathname = usePathname()
  const suppliers = new Set(items.map((i) => i.supplier.id)).size
  const units = items.reduce((a, i) => a + i.quantity, 0)
  const next = encodeURIComponent(pathname === "/cart" ? "/cart" : pathname)

  return (
    <div className="space-y-4">
      <dl className="space-y-1.5 text-sm">
        <div className="flex justify-between"><dt className="text-muted-foreground">Products</dt><dd className="tabular-nums">{num(items.length)}</dd></div>
        <div className="flex justify-between"><dt className="text-muted-foreground">Total units</dt><dd className="tabular-nums">{num(units)}</dd></div>
        <div className="flex justify-between"><dt className="text-muted-foreground">Suppliers</dt><dd className="tabular-nums">{num(suppliers)}</dd></div>
        <div className="flex justify-between border-t border-border/70 pt-2 font-semibold"><dt>Total</dt><dd className="text-right text-xs font-medium text-muted-foreground">{reason === "verification" ? "After verification" : "After sign-in"}</dd></div>
      </dl>
      {reason === "verification" ? (
        <div className="space-y-3">
          <p className="flex items-start gap-2 rounded-lg bg-amber-50 p-3 text-xs text-amber-900 ring-1 ring-amber-200 dark:bg-amber-500/10 dark:text-amber-200 dark:ring-amber-500/20"><Clock className="mt-0.5 size-3.5 shrink-0" /> Your cart is saved. As soon as your organization is verified, every item is priced for your license and business type, and you can check out.</p>
          <Button asChild variant="outline" className="w-full"><Link href="/pending-approval" onClick={onNavigate}><ShieldCheck /> Check verification status</Link></Button>
        </div>
      ) : (
        <div className="space-y-2">
          <Button asChild className="w-full" size="lg"><Link href={`/login?next=${next}`} onClick={onNavigate}><LogIn /> Sign in to see prices & check out</Link></Button>
          <Button asChild variant="outline" className="w-full"><Link href="/register" onClick={onNavigate}><UserPlus /> Create a buyer account</Link></Button>
          <p className="text-xs text-muted-foreground">Your cart is kept on this device. After you sign in, all items move to your account and the marketplace calculates wholesale prices, discounts, tax and the total for every supplier.</p>
        </div>
      )}
      <Button variant="ghost" size="sm" className="w-full text-muted-foreground" onClick={clear}><Trash2 /> Clear cart</Button>
    </div>
  )
}
