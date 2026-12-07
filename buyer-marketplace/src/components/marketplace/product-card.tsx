"use client"

import Link from "next/link"
import { Clock, Heart, Snowflake, Tag } from "lucide-react"
import { Card } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { useToggleFavourite } from "@/features/marketplace/api"
import { useAuthStore } from "@/stores/auth-store"
import { cn } from "@/lib/utils"
import type { MarketplaceProduct } from "@/types/domain"
import { AddToCart } from "./add-to-cart"
import { CardPrice, DiscountBadge } from "./price-block"
import { ProductImage } from "./product-image"
import { VerifiedBadge } from "./verified-badge"

const AVAIL: Record<string, { label: string; dot: string; text: string }> = {
  in_stock: { label: "In stock", dot: "bg-emerald-500", text: "text-emerald-700 dark:text-emerald-400" },
  limited: { label: "Limited stock", dot: "bg-amber-500", text: "text-amber-700 dark:text-amber-400" },
  out_of_stock: { label: "Out of stock", dot: "bg-red-500", text: "text-destructive" },
  made_to_order: { label: "Made to order", dot: "bg-sky-500", text: "text-brand-600 dark:text-brand-300" },
}
const RX: Record<string, string> = { prescription: "Rx", controlled: "Controlled", narcotic: "Narcotic" }

export function ProductCard({ product: p, layout = "grid" }: { product: MarketplaceProduct; layout?: "grid" | "list" }) {
  const authed = useAuthStore((s) => s.status === "authenticated")
  const fav = useToggleFavourite("products")
  const a = AVAIL[p.availability] ?? AVAIL.in_stock
  const list = layout === "list"
  const cold = p.deliveryOptions.includes("cold_chain")

  return (
    <Card className={cn(
      "group relative gap-0 overflow-hidden rounded-2xl border-border/70 p-0 transition-[transform,box-shadow,border-color] duration-200 hover:-translate-y-1 hover:border-highlight/40 hover:shadow-[var(--shadow-overlay)]",
      list && "sm:flex-row",
    )}>
      {/* Image */}
      <Link href={`/products/${p.slug}`} className={cn("relative block overflow-hidden bg-gradient-to-b from-brand-50 via-white to-white dark:from-accent/40 dark:via-card dark:to-card", list ? "aspect-[4/3] sm:aspect-auto sm:w-56 sm:shrink-0" : "aspect-[4/3]")} aria-label={p.name}>
        <ProductImage src={p.images[0]?.url} name={p.brandName || p.name} form={p.dosageForm} imgClassName="p-3 transition-transform duration-500 ease-out group-hover:scale-[1.06]" />
        <div className="absolute left-2.5 top-2.5 flex max-w-[calc(100%-3.5rem)] flex-wrap gap-1.5">
          <DiscountBadge price={p.price} />
          {p.offers.length > 0 && <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2 py-0.5 text-[11px] font-semibold text-white shadow-sm"><Tag className="size-3" /> {p.offers[0].label}</span>}
          {RX[p.prescriptionClass] && <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-bold shadow-sm ring-1", p.prescriptionClass === "prescription" ? "bg-white/95 text-red-600 ring-red-200" : "bg-red-600 text-white ring-red-700")}>{RX[p.prescriptionClass]}</span>}
        </div>
        <div className="absolute inset-x-2.5 bottom-2.5 flex flex-wrap gap-1.5">
          {cold && <span className="inline-flex items-center gap-1 rounded-full bg-white/95 px-2 py-0.5 text-[11px] font-medium text-brand-600 shadow-sm ring-1 ring-brand-100"><Snowflake className="size-3" /> Cold chain</span>}
          {p.deliveryEstimateDays && <span className="inline-flex items-center gap-1 rounded-full bg-white/95 px-2 py-0.5 text-[11px] font-medium text-foreground/80 shadow-sm ring-1 ring-border/70"><Clock className="size-3" /> {p.deliveryEstimateDays.min}–{p.deliveryEstimateDays.max} days</span>}
        </div>
      </Link>
      {authed && (
        <button
          type="button"
          className="absolute right-2.5 top-2.5 flex size-9 items-center justify-center rounded-full bg-white/95 text-muted-foreground shadow-[var(--shadow-card)] ring-1 ring-border/70 transition-colors hover:text-red-500 dark:bg-card/90"
          aria-label={p.isFavourite ? "Remove from favourites" : "Save to favourites"}
          aria-pressed={!!p.isFavourite}
          onClick={() => fav.mutate({ id: p.id, favourite: !p.isFavourite })}
        >
          <Heart className={cn("size-4", p.isFavourite && "fill-red-500 text-red-500")} />
        </button>
      )}

      {/* Details */}
      <div className="flex min-w-0 flex-1 flex-col gap-3 p-4">
        <div className="min-w-0 space-y-1">
          <p className="truncate text-[11px] font-semibold uppercase tracking-wider text-highlight">{p.category?.name ?? p.dosageForm}</p>
          <Link href={`/products/${p.slug}`} className="line-clamp-2 min-h-[2.6em] font-semibold leading-snug text-foreground transition-colors hover:text-primary">{p.name}</Link>
          <p className="line-clamp-1 text-xs text-muted-foreground">{p.genericName} · {p.strength} · <span className="capitalize">{p.dosageForm}</span> · {p.packageSize}</p>
          <p className="flex min-w-0 items-center gap-1.5 pt-0.5 text-xs">
            <Link href={`/suppliers/${p.supplier.slug}`} className="truncate font-medium text-foreground/80 hover:text-primary hover:underline">{p.supplier.name}</Link>
            <VerifiedBadge verified={p.supplier.verified} label={false} />
          </p>
        </div>

        <CardPrice price={p.price} moq={p.minOrderQty} />

        <div className="flex items-center justify-between text-xs">
          <span className={cn("inline-flex items-center gap-1.5 font-medium", a.text)}><span className={cn("size-2 rounded-full", a.dot)} /> {a.label}</span>
          {p.price.priceSource && p.price.priceSource !== "standard" && (p.price.eligiblePrice ?? 0) < (p.price.basePrice ?? 0) && <span className="font-medium text-brand-600 dark:text-brand-300">{p.price.priceSource === "tier" ? "Quantity price" : p.price.priceSource === "contract" ? "Contract price" : p.price.priceSource === "buyer_category" ? "Your category price" : "Offer price"}</span>}
        </div>

        <div className="mt-auto">
          <AddToCart product={p} compact />
        </div>
      </div>
    </Card>
  )
}

export function ProductCardSkeleton() {
  return (
    <Card className="gap-0 overflow-hidden rounded-2xl p-0">
      <Skeleton className="aspect-[4/3] rounded-none" />
      <div className="space-y-2.5 p-4"><Skeleton className="h-3 w-1/3" /><Skeleton className="h-4 w-4/5" /><Skeleton className="h-3 w-3/5" /><Skeleton className="h-12 w-full rounded-xl" /><Skeleton className="h-8 w-full" /></div>
    </Card>
  )
}

export function ProductGrid({ products, loading, count = 8, className }: { products?: MarketplaceProduct[]; loading?: boolean; count?: number; className?: string }) {
  return (
    <div className={cn("grid grid-cols-1 gap-5 min-[480px]:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4", className)}>
      {loading ? Array.from({ length: count }).map((_, i) => <ProductCardSkeleton key={i} />) : products?.map((p) => <ProductCard key={p.id} product={p} />)}
    </div>
  )
}
