"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { Lock, ShieldAlert } from "lucide-react"
import { money, num } from "@/lib/format"
import { cn } from "@/lib/utils"
import type { PriceInfo } from "@/types/domain"

const SOURCE_LABEL: Record<string, string> = {
  tier: "Quantity price",
  buyer_category: "Your category price",
  contract: "Contract price",
  promotion: "Offer price",
}

/**
 * Discount for a visible price: measured against MRP when MRP is higher, otherwise against the base wholesale
 * price (tier / contract / promotion savings). Only computed from prices the backend chose to show.
 */
export function discountOf(price: PriceInfo): { pct: number; save: number; ref: number; against: "mrp" | "base" } | null {
  if (price.visibility !== "visible") return null
  const shown = price.eligiblePrice ?? price.basePrice
  if (shown === undefined) return null
  const ref = price.mrp !== undefined && price.mrp > shown ? price.mrp : price.basePrice !== undefined && price.basePrice > shown ? price.basePrice : undefined
  if (ref === undefined) return null
  const pct = Math.round((1 - shown / ref) * 100)
  return pct >= 1 ? { pct, save: Math.round((ref - shown) * 100) / 100, ref, against: ref === price.mrp ? "mrp" : "base" } : null
}

/** "25% OFF" badge for cards and the product page (only when the buyer can see prices). */
export function DiscountBadge({ price, className }: { price: PriceInfo; className?: string }) {
  const d = discountOf(price)
  if (!d) return null
  return <span className={cn("inline-flex items-center rounded-full bg-red-600 px-1.5 py-px text-[10px] font-bold text-white", className)}>{d.pct}% OFF</span>
}

/** Renders a price exactly as the backend allowed it to be shown. Never infers hidden prices. */
export function PriceBlock({ price, size = "md", moq }: { price: PriceInfo; size?: "sm" | "md" | "lg"; moq?: number }) {
  const pathname = usePathname()
  const mrpLine = price.mrp !== undefined && <p className="text-xs text-muted-foreground">MRP <span className="tabular-nums">{money(price.mrp, price.currency)}</span></p>
  if (price.visibility === "login_required")
    return (
      <div className="space-y-0.5">
        {mrpLine}
        <Link href={`/login?next=${encodeURIComponent(pathname)}`} className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline">
          <Lock className="size-3.5" /> Sign in to see wholesale price
        </Link>
      </div>
    )
  if (price.visibility === "verification_required")
    return <div className="space-y-0.5">{mrpLine}<p className="inline-flex items-center gap-1.5 text-sm text-amber-700"><Lock className="size-3.5" /> Price shown after verification</p></div>
  if (price.visibility === "not_eligible")
    return <p className="inline-flex items-center gap-1.5 text-sm text-muted-foreground"><ShieldAlert className="size-3.5" /> Not available for your license type</p>

  const shown = price.eligiblePrice ?? price.basePrice
  const d = discountOf(price)
  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
        <span className={cn("font-bold tabular-nums text-foreground", size === "lg" ? "text-3xl" : size === "md" ? "text-xl" : "text-lg")}>{money(shown, price.currency)}</span>
        {d && <span className="whitespace-nowrap rounded-md bg-emerald-50 px-1.5 py-px text-xs font-bold text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-400 dark:ring-emerald-500/20">{d.pct}% off</span>}
        <span className="text-xs text-muted-foreground">/ unit{moq ? ` · MOQ ${num(moq)}` : ""}</span>
      </div>
      <div className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
        {d && <span className="whitespace-nowrap">{d.against === "mrp" ? "MRP " : "Was "}<s className="tabular-nums">{money(d.ref, price.currency)}</s></span>}
        {d && <span className="whitespace-nowrap font-medium text-emerald-700 dark:text-emerald-400">You save {money(d.save, price.currency)}</span>}
        {d?.against !== "mrp" && price.mrp !== undefined && <span className="whitespace-nowrap">MRP {money(price.mrp, price.currency)}</span>}
        {size !== "sm" && price.priceSource && SOURCE_LABEL[price.priceSource] && (price.eligiblePrice ?? 0) < (price.basePrice ?? 0) && <span className="font-medium text-brand-600 dark:text-brand-300">{SOURCE_LABEL[price.priceSource]}</span>}
      </div>
      {size !== "sm" && price.audience === "public" && <p className="mt-1.5 text-xs text-muted-foreground">Standard price. <Link href={`/login?next=${encodeURIComponent(pathname)}`} className="font-medium text-primary hover:underline">Sign in</Link> as a verified buyer for your contract or category price and to check out.</p>}
    </div>
  )
}

/**
 * Price panel for product cards: MRP (struck through), price after discount, % off and the saving per unit.
 * Shows only what the backend sent; hidden prices fall back to the sign-in / verification message.
 */
export function CardPrice({ price, moq }: { price: PriceInfo; moq?: number }) {
  const pathname = usePathname()
  if (price.visibility !== "visible") {
    return (
      <div className="space-y-0.5">
        {price.mrp !== undefined && <p className="text-xs text-muted-foreground">MRP <span className="font-medium tabular-nums text-foreground">{money(price.mrp, price.currency)}</span></p>}
        <PriceBlock price={price} size="sm" />
      </div>
    )
  }
  const shown = price.eligiblePrice ?? price.basePrice
  const d = discountOf(price)
  return (
    <div className="space-y-0.5">
      <p className="flex items-baseline gap-1">
        <span className="text-lg font-bold tracking-tight tabular-nums text-foreground">{money(shown, price.currency)}</span>
        <span className="text-xs text-muted-foreground">/ unit</span>
      </p>
      <p className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
        {price.mrp !== undefined && (d?.against === "mrp"
          ? <span>MRP <s className="tabular-nums">{money(price.mrp, price.currency)}</s></span>
          : <span>MRP {money(price.mrp, price.currency)}</span>)}
        {d && d.against !== "mrp" && <s className="tabular-nums">{money(d.ref, price.currency)}</s>}
        {d && <span className="font-semibold text-emerald-700 dark:text-emerald-400">{d.pct}% off</span>}
      </p>
      <p className="flex flex-wrap gap-x-2 text-[11px] text-muted-foreground">
        {d && <span className="text-emerald-700 dark:text-emerald-400">Save {money(d.save, price.currency)}</span>}
        {moq ? <span>MOQ {num(moq)}</span> : null}
        {price.audience === "public" && <Link href={`/login?next=${encodeURIComponent(pathname)}`} className="font-medium text-primary hover:underline">Your price →</Link>}
      </p>
    </div>
  )
}

export function TierTable({ price }: { price: PriceInfo }) {
  if (price.visibility !== "visible" || !price.tiers?.length) return null
  return (
    <div className="overflow-hidden rounded-lg border text-sm">
      <div className="grid grid-cols-2 bg-muted/60 px-3 py-1.5 text-xs font-medium uppercase text-muted-foreground"><span>Quantity</span><span className="text-right">Unit price</span></div>
      {price.tiers.map((t) => (
        <div key={t.minQty} className="grid grid-cols-2 border-t px-3 py-1.5 tabular-nums">
          <span>{num(t.minQty)}{t.maxQty ? `–${num(t.maxQty)}` : "+"}</span>
          <span className="text-right font-medium">{money(t.unitPrice, price.currency)}</span>
        </div>
      ))}
    </div>
  )
}
