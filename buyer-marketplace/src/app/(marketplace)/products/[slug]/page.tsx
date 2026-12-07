"use client"

import { safeHref } from "@/lib/safe-url"
import { use, useState } from "react"
import Link from "next/link"
import { ClipboardList, FileText, Heart, MessageSquare, Package, RotateCcw, ShieldCheck, Snowflake, Tag, Thermometer, Truck } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Skeleton } from "@/components/ui/skeleton"
import { ErrorState } from "@/components/common/states"
import { AddToCart } from "@/components/marketplace/add-to-cart"
import { DiscountBadge, PriceBlock, TierTable } from "@/components/marketplace/price-block"
import { PriceBreakdown } from "@/components/marketplace/price-breakdown"
import { usePurchaseGuard } from "@/components/marketplace/purchase-guard"
import { ProductImage } from "@/components/marketplace/product-image"
import { VerifiedBadge } from "@/components/marketplace/verified-badge"
import { useEquivalents, useProduct, useToggleFavourite } from "@/features/marketplace/api"
import { useStartConversation } from "@/features/messages/api"
import { date, fileSize, humanize, money, num } from "@/lib/format"
import { cn } from "@/lib/utils"
import { useAuthStore } from "@/stores/auth-store"
import type { MarketplaceProduct } from "@/types/domain"
import { SmartImage } from "@/components/common/smart-image"

function Gallery({ p }: { p: MarketplaceProduct }) {
  const [i, setI] = useState(0)
  const img = p.images[i]
  return (
    <div className="space-y-3">
      <div className="group relative aspect-square overflow-hidden rounded-2xl border border-border/70 bg-gradient-to-b from-brand-50 via-white to-white shadow-[var(--shadow-card)] dark:from-accent/40 dark:via-card dark:to-card">
        <ProductImage key={img?.id ?? "none"} src={img?.url} name={p.brandName || p.name} form={p.dosageForm} eager imgClassName="p-6 transition-transform duration-500 group-hover:scale-[1.04]" />
        <DiscountBadge price={p.price} className="absolute left-3 top-3 px-2.5 py-1 text-xs" />
        {p.images.length > 1 && <span className="absolute bottom-3 right-3 rounded-full bg-black/55 px-2 py-0.5 text-xs font-medium text-white">{i + 1} / {p.images.length}</span>}
      </div>
      {p.images.length > 1 && (
        <div className="flex gap-2 overflow-x-auto">
          {p.images.map((im, idx) => (
            <button key={im.id} type="button" onClick={() => setI(idx)} aria-label={`Image ${idx + 1}`} aria-pressed={i === idx} className={cn("size-16 shrink-0 overflow-hidden rounded-xl border bg-white transition-shadow sm:size-20 dark:bg-card", i === idx ? "border-highlight ring-2 ring-highlight/30" : "border-border/70 hover:border-highlight/50")}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <SmartImage src={im.url} alt="" width={96} height={96} sizes="96px" className="size-full object-contain p-1" />
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function Spec({ label, value }: { label: string; value?: React.ReactNode }) {
  return <div className="grid grid-cols-[150px_1fr] gap-2 border-b py-2 text-sm last:border-0"><dt className="text-muted-foreground">{label}</dt><dd className="font-medium">{value || "—"}</dd></div>
}

function Equivalents({ p }: { p: MarketplaceProduct }) {
  const q = useEquivalents(p.slug, { sort: "price" })
  const others = q.data?.items.filter((x) => x.id !== p.id) ?? []
  if (q.isPending) return <div className="space-y-2 rounded-lg border p-3" aria-busy="true">{Array.from({ length: 3 }).map((_, i) => <div key={i} className="flex items-center gap-3"><Skeleton className="size-10 rounded-md" /><Skeleton className="h-4 flex-1" /><Skeleton className="h-4 w-20" /></div>)}</div>
  if (!others.length) return <p className="text-sm text-muted-foreground">No equivalent listings from other verified suppliers.</p>
  return (
    <div className="space-y-3">
      <div className="overflow-x-auto rounded-lg border">
        <Table>
          <TableHeader><TableRow><TableHead>Product / supplier</TableHead><TableHead>Pack</TableHead><TableHead>Price</TableHead><TableHead className="text-right">MOQ</TableHead><TableHead>Availability</TableHead><TableHead className="w-[210px]"><span className="sr-only">Add to cart</span></TableHead></TableRow></TableHeader>
          <TableBody>
            {others.map((o) => (
              <TableRow key={o.id}>
                <TableCell><Link href={`/products/${o.slug}`} className="font-medium hover:underline">{o.brandName}</Link><p className="flex items-center gap-1 text-xs text-muted-foreground">{o.supplier.name} <VerifiedBadge verified={o.supplier.verified} label={false} /></p></TableCell>
                <TableCell>{o.packageSize}</TableCell>
                <TableCell><PriceBlock price={o.price} size="sm" /></TableCell>
                <TableCell className="text-right tabular-nums">{num(o.minOrderQty)}</TableCell>
                <TableCell>{humanize(o.availability)}</TableCell>
                <TableCell><AddToCart product={o} compact /></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}

export default function ProductPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params)
  const q = useProduct(slug)
  const authed = useAuthStore((s) => s.status === "authenticated")
  const fav = useToggleFavourite("products")
  const chat = useStartConversation()
  const [variantId, setVariantId] = useState<string | undefined>()
  const [qty, setQty] = useState<number | null>(null)
  const p = q.data
  const guard = usePurchaseGuard(p)

  if (q.isPending) return <div className="mx-auto grid grid-cols-1 max-w-7xl gap-8 px-4 py-8 lg:grid-cols-2"><Skeleton className="aspect-square" /><div className="space-y-4"><Skeleton className="h-8 w-3/4" /><Skeleton className="h-40" /><Skeleton className="h-24" /></div></div>
  if (q.error || !p) return <div className="mx-auto max-w-7xl px-4 py-12"><ErrorState error={q.error} onRetry={() => q.refetch()} /></div>

  const variant = p.variants.find((v) => v.id === variantId)
  const price = variant?.price ?? p.price
  const moq = variant?.minOrderQty ?? p.minOrderQty
  const quantity = Math.max(qty ?? moq, moq)
  const shownProduct = variant ? { ...p, minOrderQty: moq, price } : p

  return (
    <div className="mx-auto max-w-7xl px-4 py-6">
      <nav aria-label="Breadcrumb" className="mb-4 text-sm text-muted-foreground">
        <Link href="/" className="hover:underline">Home</Link> / <Link href={`/search?category=${p.category.slug}`} className="hover:underline">{p.category.name}</Link> / <span className="text-foreground">{p.name}</span>
      </nav>
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <Gallery p={p} />
        <div className="min-w-0 space-y-5">
          <div>
            <div className="mb-2 flex flex-wrap gap-1.5">
              {p.prescriptionClass !== "otc" && <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-semibold text-foreground/80">{p.prescriptionClass === "prescription" ? "Prescription (Rx)" : humanize(p.prescriptionClass)}</span>}
              {p.deliveryOptions.includes("cold_chain") && <span className="inline-flex items-center gap-1 rounded-full bg-brand-50 px-2 py-0.5 text-xs font-medium text-brand-600"><Snowflake className="size-3" /> Cold chain</span>}
            </div>
            <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{p.name}</h1>
            <p className="mt-1 text-muted-foreground">{p.composition.map((c) => `${c.name} ${c.strength}`).join(" + ") || p.genericName}</p>
            <p className="mt-2 text-sm">By <b>{p.manufacturer}</b> · Sold by <Link href={`/suppliers/${p.supplier.slug}`} className="font-medium text-primary hover:underline">{p.supplier.name}</Link> <VerifiedBadge verified={p.supplier.verified} /></p>
          </div>

          <Card className="gap-4 p-5">
            <PriceBlock price={price} size="lg" moq={moq} />
            {p.variants.length > 0 && (
              <div className="space-y-2">
                <p className="text-sm font-medium">Pack size</p>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant={!variantId ? "default" : "outline"} onClick={() => { setVariantId(undefined); setQty(null) }}>{p.packageSize}</Button>
                  {p.variants.map((v) => <Button key={v.id} size="sm" variant={variantId === v.id ? "default" : "outline"} onClick={() => { setVariantId(v.id); setQty(null) }}>{v.packageSize}</Button>)}
                </div>
              </div>
            )}
            <TierTable price={price} />
            {p.offers.length > 0 && (
              <ul className="space-y-1.5">
                {p.offers.map((o) => <li key={o.id} className="flex items-start gap-2 rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-900"><Tag className="mt-0.5 size-4 shrink-0" /> <span><b>{o.label}</b> — {o.description} <span className="text-xs text-emerald-800/70">until {date(o.endsAt)}</span></span></li>)}
              </ul>
            )}
            <AddToCart product={shownProduct} variantId={variantId} quantity={quantity} onQuantityChange={setQty} />
            {guard.ok && price.visibility === "visible" && <PriceBreakdown productId={p.id} variantId={variantId} quantity={quantity} />}
            <div className="flex flex-wrap gap-2">
              <Button asChild variant="outline" size="sm"><Link href={`/account/rfqs/new?productId=${p.id}&qty=${quantity}`}><ClipboardList /> Request bulk quote</Link></Button>
              {authed && <Button variant="outline" size="sm" onClick={() => fav.mutate({ id: p.id, favourite: !p.isFavourite })}><Heart className={cn(p.isFavourite && "fill-red-500 text-red-500")} /> {p.isFavourite ? "Saved" : "Save"}</Button>}
              {authed && <Button variant="outline" size="sm" disabled={chat.isPending} onClick={() => chat.mutate({ type: "supplier", participantId: p.supplier.id, subject: p.name })}><MessageSquare /> Ask supplier</Button>}
            </div>
          </Card>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="flex gap-2 rounded-lg border p-3 text-sm"><Truck className="size-5 shrink-0 text-primary" /><div><p className="font-medium">Estimated delivery</p><p className="text-muted-foreground">{p.deliveryEstimateDays ? `${p.deliveryEstimateDays.min}–${p.deliveryEstimateDays.max} business days` : "Confirmed at checkout"}</p></div></div>
            <div className="flex gap-2 rounded-lg border p-3 text-sm"><Package className="size-5 shrink-0 text-primary" /><div><p className="font-medium">Availability</p><p className="text-muted-foreground">{humanize(p.availability)}{p.availableQty !== undefined ? ` · ${num(p.availableQty)} units` : ""}</p></div></div>
            <div className="flex gap-2 rounded-lg border p-3 text-sm"><Thermometer className="size-5 shrink-0 text-primary" /><div><p className="font-medium">Shelf life</p><p className="text-muted-foreground">{p.batchInfo?.nearestExpiry ? `Nearest batch expiry ${date(p.batchInfo.nearestExpiry, "MMM yyyy")}` : p.batchInfo?.minRemainingShelfLifeMonths ? `≥ ${p.batchInfo.minRemainingShelfLifeMonths} months` : "Disclosed on invoice"}</p></div></div>
          </div>
        </div>
      </div>

      <Tabs defaultValue="details" className="mt-10">
        <TabsList className="flex-wrap">
          <TabsTrigger value="details">Details</TabsTrigger>
          <TabsTrigger value="regulatory">Regulatory & storage</TabsTrigger>
          <TabsTrigger value="suppliers">Other suppliers{p.equivalentCount ? ` (${p.equivalentCount})` : ""}</TabsTrigger>
          <TabsTrigger value="docs">Documents</TabsTrigger>
          <TabsTrigger value="returns">Returns</TabsTrigger>
        </TabsList>
        <TabsContent value="details" className="mt-4">
          <Card><CardContent className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <dl>
              <Spec label="Brand" value={p.brandName} />
              <Spec label="Generic name" value={p.genericName} />
              <Spec label="Composition" value={p.composition.map((c) => `${c.name} ${c.strength}`).join(", ")} />
              <Spec label="Strength" value={p.strength} />
              <Spec label="Dosage form" value={humanize(p.dosageForm)} />
              <Spec label="Package size" value={p.packageSize} />
              <Spec label="Unit of sale" value={humanize(p.unit)} />
              <Spec label="Manufacturer" value={p.manufacturer} />
              <Spec label="Category" value={p.category.name} />
              <Spec label="Order quantity" value={`Min ${num(p.minOrderQty)}${p.maxOrderQty ? ` · Max ${num(p.maxOrderQty)}` : ""}`} />
            </dl>
            {p.description && <p className="whitespace-pre-line text-sm text-muted-foreground">{p.description}</p>}
          </CardContent></Card>
        </TabsContent>
        <TabsContent value="regulatory" className="mt-4">
          <Card><CardContent>
            <dl className="max-w-2xl">
              <Spec label="Registration no." value={p.registrationNumber} />
              <Spec label="Regulatory class" value={p.regulatoryClass} />
              <Spec label="Prescription class" value={humanize(p.prescriptionClass)} />
              <Spec label="Storage" value={`${humanize(p.storage.condition)}${p.storage.minTempC !== undefined ? ` (${p.storage.minTempC}–${p.storage.maxTempC}°C)` : ""}`} />
              <Spec label="Handling" value={p.storage.notes} />
              <Spec label="Batch expiry" value={p.batchInfo?.nearestExpiry ? date(p.batchInfo.nearestExpiry, "MMM yyyy") : "Disclosed per shipment"} />
            </dl>
            <p className="mt-4 flex items-start gap-2 text-xs text-muted-foreground"><ShieldCheck className="mt-0.5 size-4 shrink-0" /> Product listings are reviewed by marketplace compliance. Purchase eligibility depends on your verified license.</p>
          </CardContent></Card>
        </TabsContent>
        <TabsContent value="suppliers" className="mt-4"><Equivalents p={p} /></TabsContent>
        <TabsContent value="docs" className="mt-4">
          <Card><CardContent>
            {p.documents.length === 0 ? <p className="text-sm text-muted-foreground">No documents published.</p> : (
              <ul className="space-y-2">{p.documents.map((d) => <li key={d.id}><a href={safeHref(d.url) ?? "#"} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 text-sm text-primary hover:underline"><FileText className="size-4" /> {d.name} <span className="text-xs text-muted-foreground">({fileSize(d.size)})</span></a></li>)}</ul>
            )}
          </CardContent></Card>
        </TabsContent>
        <TabsContent value="returns" className="mt-4">
          <Card><CardHeader><CardTitle className="flex items-center gap-2 text-base"><RotateCcw className="size-4" /> Return policy</CardTitle></CardHeader><CardContent><p className="whitespace-pre-line text-sm text-muted-foreground">{p.returnPolicy ?? "Returns accepted for damaged, short-shipped, wrong or near-expiry deliveries reported within 7 days of receipt, subject to supplier inspection."}</p></CardContent></Card>
        </TabsContent>
      </Tabs>
      {price.visibility === "visible" && p.price.mrp !== undefined && <p className="mt-4 text-xs text-muted-foreground">MRP {money(p.price.mrp, p.price.currency)} is the maximum retail price fixed by regulation where applicable.</p>}
    </div>
  )
}
