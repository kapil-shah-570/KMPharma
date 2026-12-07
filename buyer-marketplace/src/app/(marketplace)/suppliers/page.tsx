"use client"

import { Suspense } from "react"
import { ChevronLeft, ChevronRight } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { EmptyState, ErrorState } from "@/components/common/states"
import { DataToolbar } from "@/components/data-table/toolbar"
import { SupplierCard } from "@/components/marketplace/supplier-card"
import { useSuppliers } from "@/features/marketplace/api"
import { useListParams } from "@/hooks/use-list-params"
import { num } from "@/lib/format"

function Suppliers() {
  const { params, setParams } = useListParams({ limit: 24, sort: "name" })
  const q = useSuppliers(params)
  const meta = q.data?.meta
  return (
    <>
      <DataToolbar params={params} setParams={setParams} searchPlaceholder="Search companies or distributors…" filters={[
        { key: "type", label: "Type", options: [{ value: "manufacturer", label: "Manufacturers" }, { value: "pharmaceutical_company", label: "Pharmaceutical companies" }, { value: "authorized_distributor", label: "Authorized distributors" }] },
        { key: "province", label: "Province", options: ["Koshi", "Madhesh", "Bagmati", "Gandaki", "Lumbini", "Karnali", "Sudurpashchim"].map((p) => ({ value: p, label: p })) },
        { key: "sort", label: "Sort", options: [{ value: "-rating", label: "Top rated" }, { value: "-productCount", label: "Most products" }, { value: "-memberSince", label: "Newest" }] },
      ]} />
      {q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {q.isLoading ? Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-36" />) : q.data?.items.map((s) => <SupplierCard key={s.id} s={s} />)}
        </div>
      )}
      {q.data?.items.length === 0 && <EmptyState title="No suppliers match your filters" />}
      {meta && meta.totalPages > 1 && (
        <nav aria-label="Pagination" className="mt-8 flex items-center justify-center gap-2">
          <Button variant="outline" size="sm" disabled={meta.page <= 1} onClick={() => setParams({ page: meta.page - 1 }, { resetPage: false })}><ChevronLeft /> Previous</Button>
          <span className="px-3 text-sm">Page {meta.page} of {meta.totalPages} · {num(meta.total)} suppliers</span>
          <Button variant="outline" size="sm" disabled={meta.page >= meta.totalPages} onClick={() => setParams({ page: meta.page + 1 }, { resetPage: false })}>Next <ChevronRight /></Button>
        </nav>
      )}
    </>
  )
}

export default function SuppliersPage() {
  return (
    <div className="mx-auto max-w-7xl px-4 py-6">
      <h1 className="text-2xl font-semibold tracking-tight">Verified suppliers</h1>
      <p className="mb-6 text-sm text-muted-foreground">Licensed pharmaceutical manufacturers, companies and authorized distributors.</p>
      <Suspense><Suppliers /></Suspense>
    </div>
  )
}
