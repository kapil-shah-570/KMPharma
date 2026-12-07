"use client"

import { AlertTriangle, Loader2 } from "lucide-react"
import { Skeleton } from "@/components/ui/skeleton"
import { usePriceQuote } from "@/features/marketplace/api"
import { useDebounce } from "@/hooks/use-debounce"
import { money, num } from "@/lib/format"

/** Live, server-calculated price for the selected quantity. */
export function PriceBreakdown({ productId, variantId, quantity }: { productId: string; variantId?: string; quantity: number }) {
  const q = useDebounce(quantity, 300)
  const quote = usePriceQuote(productId, q, variantId)
  const d = quote.data
  if (quote.isLoading) return <Skeleton className="h-36" />
  if (quote.error || !d) return <p className="text-sm text-muted-foreground">Price for this quantity is unavailable right now.</p>
  return (
    <div className="space-y-1.5 rounded-lg border bg-muted/30 p-3 text-sm" aria-live="polite">
      <div className="flex items-center justify-between">
        <span className="font-medium">Price for {num(d.quantity)} units {d.freeQty > 0 && <span className="text-emerald-700">+ {num(d.freeQty)} free</span>}</span>
        {quote.isFetching && <Loader2 className="size-3.5 animate-spin text-muted-foreground" />}
      </div>
      <div className="flex justify-between"><span className="text-muted-foreground">Base wholesale ({money(d.unitBasePrice, d.currency)} × {num(d.quantity)})</span><span className="tabular-nums">{money(d.unitBasePrice * d.quantity, d.currency)}</span></div>
      {d.discounts.map((x) => <div key={x.label} className="flex justify-between text-emerald-700"><span>{x.label}</span><span className="tabular-nums">−{money(x.amount, d.currency)}</span></div>)}
      <div className="flex justify-between"><span className="text-muted-foreground">Subtotal ({money(d.unitPrice, d.currency)} / unit)</span><span className="tabular-nums">{money(d.lineSubtotal, d.currency)}</span></div>
      <div className="flex justify-between"><span className="text-muted-foreground">Tax ({d.taxRate}%)</span><span className="tabular-nums">{money(d.tax, d.currency)}</span></div>
      <div className="flex justify-between border-t pt-1.5 font-semibold"><span>Total before shipping</span><span className="tabular-nums">{money(d.total, d.currency)}</span></div>
      {!d.moqMet && <p className="flex items-center gap-1 text-xs text-amber-700"><AlertTriangle className="size-3" /> Below minimum order quantity</p>}
      {d.warnings.map((w) => <p key={w} className="flex items-center gap-1 text-xs text-amber-700"><AlertTriangle className="size-3" /> {w}</p>)}
      <p className="text-[11px] text-muted-foreground">Shipping is calculated at checkout. Final price is confirmed when you place the order.</p>
    </div>
  )
}
