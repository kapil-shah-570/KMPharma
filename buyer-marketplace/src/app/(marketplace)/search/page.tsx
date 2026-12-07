"use client"

import { Suspense, useState } from "react"
import Link from "next/link"
import { ChevronLeft, ChevronRight, LayoutGrid, List, SlidersHorizontal, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet"
import { Skeleton } from "@/components/ui/skeleton"
import { EmptyState, ErrorState } from "@/components/common/states"
import { ProductCard, ProductCardSkeleton } from "@/components/marketplace/product-card"
import { SEARCH_FIELDS } from "@/components/marketplace/search-bar"
import { useProductSearch } from "@/features/marketplace/api"
import { useListParams } from "@/hooks/use-list-params"
import { num } from "@/lib/format"
import { cn } from "@/lib/utils"
import { useAuthStore } from "@/stores/auth-store"
import type { ListParams } from "@/types/api"
import type { SearchFacets } from "@/types/domain"

const SORTS = [
  { value: "relevance", label: "Most relevant" },
  { value: "price", label: "Price: low to high" },
  { value: "-price", label: "Price: high to low" },
  { value: "-createdAt", label: "Newest" },
  { value: "minOrderQty", label: "Lowest MOQ" },
  { value: "deliveryDays", label: "Fastest delivery" },
]

function FacetGroup({ title, name, options, params, setParams }: {
  title: string
  name: string
  options: { value: string; label: string; count?: number }[]
  params: ListParams
  setParams: (p: ListParams) => void
}) {
  const [all, setAll] = useState(false)
  const selected = ((params[name] as string) ?? "").split(",").filter(Boolean)
  if (!options.length) return null
  const shown = all ? options : options.slice(0, 6)
  const toggle = (v: string) => {
    const next = selected.includes(v) ? selected.filter((x) => x !== v) : [...selected, v]
    setParams({ [name]: next.join(",") || undefined })
  }
  return (
    <fieldset className="border-b py-4">
      <legend className="mb-2 text-sm font-semibold">{title}</legend>
      <div className="space-y-2">
        {shown.map((o) => (
          <label key={o.value} className="flex cursor-pointer items-center gap-2 text-sm">
            <Checkbox checked={selected.includes(o.value)} onCheckedChange={() => toggle(o.value)} />
            <span className="flex-1 truncate">{o.label}</span>
            {o.count !== undefined && <span className="text-xs text-muted-foreground">{num(o.count)}</span>}
          </label>
        ))}
      </div>
      {options.length > 6 && <button type="button" className="mt-2 text-xs font-medium text-primary hover:underline" onClick={() => setAll(!all)}>{all ? "Show less" : `Show all ${options.length}`}</button>}
    </fieldset>
  )
}

function Filters({ facets, params, setParams, canSeePrices }: { facets?: SearchFacets; params: ListParams; setParams: (p: ListParams) => void; canSeePrices: boolean }) {
  const [min, setMin] = useState((params.priceMin as string) ?? "")
  const [max, setMax] = useState((params.priceMax as string) ?? "")
  const [moq, setMoq] = useState((params.moqMax as string) ?? "")
  const bool = (key: string, label: string) => (
    <label className="flex cursor-pointer items-center gap-2 text-sm">
      <Checkbox checked={params[key] === "true"} onCheckedChange={(c) => setParams({ [key]: c ? "true" : undefined })} /> {label}
    </label>
  )
  if (!facets) return <div className="space-y-3">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-24" />)}</div>
  return (
    <div>
      <div className="space-y-2 border-b pb-4">
        {bool("inStock", "In stock only")}
        {bool("offers", "Eligible offers")}
        {bool("registered", "Has product registration no.")}
        {bool("verifiedOnly", "Verified suppliers only")}
      </div>
      <FacetGroup title="Category" name="category" options={facets.categories.map((c) => ({ value: c.id, label: c.name, count: c.count }))} params={params} setParams={setParams} />
      <FacetGroup title="Manufacturer" name="manufacturer" options={facets.manufacturers.map((m) => ({ value: m.value, label: m.value, count: m.count }))} params={params} setParams={setParams} />
      <FacetGroup title="Pharmaceutical company" name="supplier" options={facets.suppliers.map((s) => ({ value: s.id, label: s.name, count: s.count }))} params={params} setParams={setParams} />
      <FacetGroup title="Dosage form" name="dosageForm" options={facets.dosageForms.map((m) => ({ value: m.value, label: m.value, count: m.count }))} params={params} setParams={setParams} />
      <FacetGroup title="Strength" name="strength" options={facets.strengths.map((m) => ({ value: m.value, label: m.value, count: m.count }))} params={params} setParams={setParams} />
      <FacetGroup title="Package size" name="packageSize" options={facets.packageSizes.map((m) => ({ value: m.value, label: m.value, count: m.count }))} params={params} setParams={setParams} />
      <FacetGroup title="Supplier location" name="province" options={facets.provinces.map((m) => ({ value: m.value, label: m.value, count: m.count }))} params={params} setParams={setParams} />
      <FacetGroup title="Availability" name="availability" options={[{ value: "in_stock", label: "In stock" }, { value: "limited", label: "Limited" }, { value: "made_to_order", label: "Made to order" }]} params={params} setParams={setParams} />
      <FacetGroup title="Delivery options" name="delivery" options={[{ value: "express", label: "Express" }, { value: "cold_chain", label: "Cold chain" }, { value: "pickup", label: "Pickup" }]} params={params} setParams={setParams} />
      {canSeePrices && (
        <fieldset className="border-b py-4">
          <legend className="mb-2 text-sm font-semibold">Wholesale price (per unit)</legend>
          <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); setParams({ priceMin: min || undefined, priceMax: max || undefined }) }}>
            <Input type="number" min={0} placeholder={facets.priceRange ? String(Math.floor(facets.priceRange.min)) : "Min"} aria-label="Minimum price" value={min} onChange={(e) => setMin(e.target.value)} className="h-8" />
            <span>–</span>
            <Input type="number" min={0} placeholder={facets.priceRange ? String(Math.ceil(facets.priceRange.max)) : "Max"} aria-label="Maximum price" value={max} onChange={(e) => setMax(e.target.value)} className="h-8" />
            <Button type="submit" size="sm" variant="outline" className="h-8">Go</Button>
          </form>
        </fieldset>
      )}
      <fieldset className="py-4">
        <legend className="mb-2 text-sm font-semibold">Minimum order quantity</legend>
        <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); setParams({ moqMax: moq || undefined }) }}>
          <Label htmlFor="moq" className="whitespace-nowrap text-xs text-muted-foreground">Up to</Label>
          <Input id="moq" type="number" min={1} value={moq} onChange={(e) => setMoq(e.target.value)} className="h-8" />
          <Button type="submit" size="sm" variant="outline" className="h-8">Go</Button>
        </form>
      </fieldset>
    </div>
  )
}

const FILTER_KEYS = ["category", "manufacturer", "supplier", "dosageForm", "strength", "packageSize", "province", "availability", "delivery", "inStock", "offers", "registered", "verifiedOnly", "priceMin", "priceMax", "moqMax", "featured"]

function SearchResults() {
  const { params, setParams } = useListParams({ limit: 24 })
  const [layout, setLayout] = useState<"grid" | "list">("grid")
  const [mobileFilters, setMobileFilters] = useState(false)
  const q = useProductSearch(params)
  const org = useAuthStore((s) => s.organization)
  const canSeePrices = org?.status === "verified"
  const meta = q.data?.meta
  const active = FILTER_KEYS.filter((k) => params[k])
  const fieldLabel = SEARCH_FIELDS.find((f) => f.value === params.field)?.label

  return (
    <div className="mx-auto max-w-7xl px-4 py-6">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{params.q ? <>Results for “{params.q}”</> : "All products"}</h1>
          <p className="text-sm text-muted-foreground">{meta ? `${num(meta.total)} products` : "Searching…"}{fieldLabel && params.field !== "all" ? ` · matching ${fieldLabel.toLowerCase()}` : ""}</p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" className="lg:hidden" onClick={() => setMobileFilters(true)}><SlidersHorizontal /> Filters{active.length ? ` (${active.length})` : ""}</Button>
          <Select value={(params.sort as string) ?? "relevance"} onValueChange={(v) => setParams({ sort: v === "relevance" ? undefined : v })}>
            <SelectTrigger size="sm" className="w-[180px]" aria-label="Sort by"><SelectValue /></SelectTrigger>
            <SelectContent>{SORTS.filter((s) => canSeePrices || !s.value.includes("price")).map((s) => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}</SelectContent>
          </Select>
          <div className="hidden rounded-md border sm:flex" role="group" aria-label="Layout">
            <Button variant={layout === "grid" ? "secondary" : "ghost"} size="icon" className="size-8 rounded-r-none" aria-pressed={layout === "grid"} aria-label="Grid view" onClick={() => setLayout("grid")}><LayoutGrid /></Button>
            <Button variant={layout === "list" ? "secondary" : "ghost"} size="icon" className="size-8 rounded-l-none" aria-pressed={layout === "list"} aria-label="List view" onClick={() => setLayout("list")}><List /></Button>
          </div>
        </div>
      </div>

      {active.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-2">
          {active.map((k) => (
            <button key={k} type="button" onClick={() => setParams({ [k]: undefined })} className="inline-flex items-center gap-1 rounded-full bg-accent px-3 py-1 text-xs font-medium text-accent-foreground hover:bg-accent/70">
              {k}: {String(params[k]).split(",").length > 1 ? `${String(params[k]).split(",").length} selected` : String(params[k])} <X className="size-3" />
            </button>
          ))}
          <Button variant="link" size="sm" onClick={() => setParams(Object.fromEntries(FILTER_KEYS.map((k) => [k, undefined])))}>Clear all</Button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[260px_1fr]">
        <aside className="hidden lg:block" aria-label="Filters"><Filters facets={q.data?.facets} params={params} setParams={setParams} canSeePrices={canSeePrices} /></aside>
        <div className="min-w-0">
          {q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : q.isLoading ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">{Array.from({ length: 9 }).map((_, i) => <ProductCardSkeleton key={i} />)}</div>
          ) : !q.data?.items.length ? (
            <EmptyState title="No products found" description="Try a different spelling, the generic name, or fewer filters. You can also request a quotation for products not listed." action={<Button asChild variant="outline"><Link href="/account/rfqs/new">Request a quotation</Link></Button>} />
          ) : (
            <div className={cn("grid grid-cols-1 gap-4", layout === "grid" ? "sm:grid-cols-2 xl:grid-cols-3" : "", q.isFetching && "opacity-70")}>
              {q.data.items.map((p) => <ProductCard key={p.id} product={p} layout={layout} />)}
            </div>
          )}
          {meta && meta.totalPages > 1 && (
            <nav aria-label="Pagination" className="mt-8 flex items-center justify-center gap-2">
              <Button variant="outline" size="sm" disabled={meta.page <= 1} onClick={() => { setParams({ page: meta.page - 1 }, { resetPage: false }); window.scrollTo({ top: 0 }) }}><ChevronLeft /> Previous</Button>
              <span className="px-3 text-sm tabular-nums">Page {meta.page} of {meta.totalPages}</span>
              <Button variant="outline" size="sm" disabled={meta.page >= meta.totalPages} onClick={() => { setParams({ page: meta.page + 1 }, { resetPage: false }); window.scrollTo({ top: 0 }) }}>Next <ChevronRight /></Button>
            </nav>
          )}
        </div>
      </div>

      <Sheet open={mobileFilters} onOpenChange={setMobileFilters}>
        <SheetContent side="left" className="w-80 overflow-y-auto p-4">
          <SheetTitle>Filters</SheetTitle>
          <Filters facets={q.data?.facets} params={params} setParams={setParams} canSeePrices={canSeePrices} />
          <Button className="mt-4 w-full" onClick={() => setMobileFilters(false)}>Show {meta ? num(meta.total) : ""} results</Button>
        </SheetContent>
      </Sheet>
    </div>
  )
}

export default function SearchPage() {
  return <Suspense><SearchResults /></Suspense>
}
