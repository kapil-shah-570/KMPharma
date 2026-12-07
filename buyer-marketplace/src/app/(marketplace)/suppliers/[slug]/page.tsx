"use client"

import { Suspense, use } from "react"
import { BadgeCheck, Building2, Clock, Heart, MapPin, MessageSquare, PackageCheck, Star, Truck } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { ErrorState } from "@/components/common/states"
import { DataToolbar } from "@/components/data-table/toolbar"
import { ProductGrid } from "@/components/marketplace/product-card"
import { VerifiedBadge } from "@/components/marketplace/verified-badge"
import { useProductSearch, useSupplier, useToggleFavourite } from "@/features/marketplace/api"
import { useStartConversation } from "@/features/messages/api"
import { useListParams } from "@/hooks/use-list-params"
import { date, humanize, money, pct } from "@/lib/format"
import { cn } from "@/lib/utils"
import { useAuthStore } from "@/stores/auth-store"
import { SmartImage } from "@/components/common/smart-image"

function Catalogue({ supplierId }: { supplierId: string }) {
  const { params, setParams } = useListParams({ limit: 12 })
  const q = useProductSearch({ ...params, supplier: supplierId })
  return (
    <>
      <DataToolbar params={params} setParams={setParams} searchPlaceholder="Search this supplier's catalogue…" />
      <ProductGrid products={q.data?.items} loading={q.isLoading} />
      {q.data && q.data.meta.page < q.data.meta.totalPages && <div className="mt-6 text-center"><Button variant="outline" onClick={() => setParams({ limit: Number(params.limit ?? 12) + 12 }, { resetPage: false })}>Load more</Button></div>}
    </>
  )
}

export default function SupplierPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params)
  const q = useSupplier(slug)
  const authed = useAuthStore((s) => s.status === "authenticated")
  const fav = useToggleFavourite("suppliers")
  const chat = useStartConversation()
  const s = q.data

  if (q.isPending) return <div className="mx-auto max-w-7xl px-4 py-8"><Skeleton className="h-40" /></div>
  if (q.error || !s) return <div className="mx-auto max-w-7xl px-4 py-12"><ErrorState error={q.error} onRetry={() => q.refetch()} /></div>

  return (
    <div className="mx-auto max-w-7xl space-y-8 px-4 py-6">
      <Card className="flex flex-col gap-5 p-6 md:flex-row md:items-center">
        {s.logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <SmartImage src={s.logoUrl} alt="" width={80} height={80} sizes="80px" priority className="size-20 rounded-xl border object-contain p-2" />
        ) : <span className="flex size-20 items-center justify-center rounded-xl bg-accent text-primary"><Building2 className="size-10" /></span>}
        <div className="flex-1 space-y-1">
          <h1 className="flex flex-wrap items-center gap-2 text-2xl font-semibold">{s.name} <VerifiedBadge verified={s.verified} /></h1>
          <p className="text-sm text-muted-foreground">{humanize(s.type)} · <MapPin className="inline size-3.5" /> {s.location.city}, {s.location.province} · On marketplace since {date(s.memberSince, "MMM yyyy")}</p>
          {s.rating && <p className="flex items-center gap-1 text-sm"><Star className="size-4 fill-amber-400 text-amber-400" /> <b>{s.rating.average.toFixed(1)}</b> <span className="text-muted-foreground">from {s.rating.count} verified buyer reviews</span></p>}
        </div>
        {authed && (
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => fav.mutate({ id: s.id, favourite: !s.isFavourite })}><Heart className={cn(s.isFavourite && "fill-red-500 text-red-500")} /> {s.isFavourite ? "Favourite" : "Save supplier"}</Button>
            <Button onClick={() => chat.mutate({ type: "supplier", participantId: s.id, subject: `Enquiry for ${s.name}` })} disabled={chat.isPending}><MessageSquare /> Contact</Button>
          </div>
        )}
      </Card>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { icon: PackageCheck, label: "Fulfilment rate", value: pct(s.metrics.fulfilmentRate) },
          { icon: Truck, label: "On-time delivery", value: pct(s.metrics.onTimeRate) },
          { icon: Clock, label: "Avg. response", value: s.metrics.avgResponseHours !== undefined ? `${s.metrics.avgResponseHours.toFixed(0)} hours` : "—" },
          { icon: BadgeCheck, label: "Minimum order", value: s.minOrderValue ? money(s.minOrderValue) : "None" },
        ].map((m) => <Card key={m.label} className="flex-row items-center gap-3 p-4"><m.icon className="size-5 text-primary" /><div><p className="text-xs text-muted-foreground">{m.label}</p><p className="font-semibold">{m.value}</p></div></Card>)}
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2"><CardHeader><CardTitle className="text-base">About</CardTitle></CardHeader><CardContent><p className="whitespace-pre-line text-sm text-muted-foreground">{s.about ?? "No description provided."}</p>
          {s.deliveryRegions.length > 0 && <p className="mt-4 text-sm"><b>Delivers to:</b> {s.deliveryRegions.join(", ")}</p>}
          {s.categories.length > 0 && <div className="mt-3 flex flex-wrap gap-1.5">{s.categories.map((c) => <span key={c.id} className="rounded-full bg-muted px-2.5 py-0.5 text-xs">{c.name}</span>)}</div>}
        </CardContent></Card>
        <Card><CardHeader><CardTitle className="text-base">Business verification</CardTitle></CardHeader><CardContent className="space-y-2">
          {s.licenses.map((l) => (
            <div key={l.number} className="flex items-start justify-between gap-2 text-sm">
              <div><p className="font-medium">{humanize(l.type)}</p><p className="text-xs text-muted-foreground">{l.number}{l.expiresAt ? ` · valid until ${date(l.expiresAt)}` : ""}</p></div>
              {l.verified && <BadgeCheck className="size-4 shrink-0 text-primary" aria-label="Verified" />}
            </div>
          ))}
          {!s.licenses.length && <p className="text-sm text-muted-foreground">Verification details available to verified buyers.</p>}
        </CardContent></Card>
      </div>
      <section>
        <h2 className="mb-4 text-xl font-semibold">Authorized product catalogue</h2>
        <Suspense><Catalogue supplierId={s.id} /></Suspense>
      </section>
    </div>
  )
}
