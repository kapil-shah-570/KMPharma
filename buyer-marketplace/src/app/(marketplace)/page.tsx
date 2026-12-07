"use client"

import Link from "next/link"
import { ChevronRight, Pill, ShieldCheck } from "lucide-react"
import { Skeleton } from "@/components/ui/skeleton"
import { ErrorState } from "@/components/common/states"
import { BannerSlider } from "@/components/marketplace/banner-slider"
import { ProductGrid } from "@/components/marketplace/product-card"
import { Section } from "@/components/marketplace/section"
import { SupplierCard } from "@/components/marketplace/supplier-card"
import { useHome } from "@/features/marketplace/api"
import { num } from "@/lib/format"
import { cn } from "@/lib/utils"
import { useAuthStore } from "@/stores/auth-store"

const TINTS = ["bg-sky-100 text-sky-700", "bg-emerald-100 text-emerald-700", "bg-amber-100 text-amber-700", "bg-rose-100 text-rose-700", "bg-violet-100 text-violet-700", "bg-teal-100 text-teal-700"]

/**
 * Store-style home: marketing banner slider (managed by admins) → categories → products.
 * Search lives in the header on every page.
 */
export default function HomePage() {
  const home = useHome()
  const { status, organization } = useAuthStore()
  const d = home.data
  const loading = home.isLoading || status === "idle" || status === "loading"

  return (
    <>
      <div className="mx-auto max-w-7xl px-4 pt-4 sm:pt-6">
        <BannerSlider banners={d?.banners} loading={loading} />
      </div>

      {status === "authenticated" && organization && organization.status !== "verified" && (
        <div className="mx-auto mt-4 max-w-7xl px-4">
          <div className="flex flex-wrap items-center gap-2 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-100 dark:ring-amber-900">
            <ShieldCheck className="size-4" /> Your organization is <b>{organization.status}</b>. Wholesale prices and purchasing unlock after verification.
            <Link href="/pending-approval" className="font-semibold underline">View status</Link>
          </div>
        </div>
      )}

      {home.error ? (
        <div className="mx-auto max-w-7xl px-4 py-10"><ErrorState error={home.error} onRetry={() => home.refetch()} /></div>
      ) : (
        <>
          <Section title="Shop by category" href="/search" className="pb-4">
            <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-6">
              {loading
                ? Array.from({ length: 6 }).map((_, i) => <div key={i} className="flex flex-col items-center gap-2 rounded-xl border p-4"><Skeleton className="size-12 rounded-full" /><Skeleton className="h-4 w-20" /></div>)
                : d?.popularCategories.map((c, i) => (
                  <Link key={c.id} href={`/search?category=${c.slug}`} className="group flex flex-col items-center gap-2 rounded-xl border bg-card p-4 text-center shadow-[var(--shadow-card)] transition-[transform,box-shadow,border-color] duration-200 hover:-translate-y-0.5 hover:border-highlight/40 hover:shadow-[var(--shadow-raised)]">
                    <span className={cn("flex size-12 items-center justify-center rounded-full dark:bg-accent dark:text-accent-foreground", TINTS[i % TINTS.length])}><Pill className="size-5" /></span>
                    <span className="line-clamp-2 text-sm font-medium group-hover:text-primary">{c.name}</span>
                    {c.productCount !== undefined && <span className="text-xs text-muted-foreground">{num(c.productCount)} {c.productCount === 1 ? "product" : "products"}</span>}
                  </Link>
                ))}
            </div>
          </Section>

          <Section title="Featured products" description={status === "authenticated" ? "Products you're eligible to purchase." : "Sign in to see wholesale prices for your business type."} href="/search?featured=true">
            <ProductGrid products={d?.featuredProducts} loading={loading} />
          </Section>

          {(loading || !!d?.wholesaleOffers.length) && (
            <div className="border-y border-border/60 bg-surface">
              <Section title="Wholesale offers" description="Limited-time schemes from verified suppliers." href="/search?offers=true">
                <ProductGrid products={d?.wholesaleOffers} loading={loading} count={4} />
              </Section>
            </div>
          )}

          {(loading || !!d?.bulkOffers.length) && (
            <Section title="Bulk purchasing offers" description="Better unit prices on larger quantities." href="/search?offers=bulk">
              <ProductGrid products={d?.bulkOffers} loading={loading} count={4} />
            </Section>
          )}

          <Section title="Recently added" href="/search?sort=-createdAt" className="pt-0">
            <ProductGrid products={d?.recentProducts} loading={loading} count={4} />
          </Section>

          {(loading || !!d?.featuredSuppliers.length) && (
            <Section title="Verified suppliers" href="/suppliers" className="pt-0">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {loading ? Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-32" />) : d?.featuredSuppliers.map((s) => <SupplierCard key={s.id} s={s} />)}
              </div>
              <Link href="/suppliers" className="mt-4 inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline sm:hidden">All suppliers <ChevronRight className="size-4" /></Link>
            </Section>
          )}
        </>
      )}
    </>
  )
}
