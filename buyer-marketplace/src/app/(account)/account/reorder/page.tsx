"use client"

import { Suspense, useState } from "react"
import Link from "next/link"
import { EyeOff, ShoppingCart, Sparkles } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { DataTable } from "@/components/data-table/data-table"
import { DataToolbar } from "@/components/data-table/toolbar"
import { useBulkAddToCart } from "@/features/cart/api"
import { branches } from "@/features/organization/api"
import { reorderSuggestions } from "@/features/reorder/api"
import { useListParams } from "@/hooks/use-list-params"
import { date, money, num } from "@/lib/format"
import { cn } from "@/lib/utils"
import { differenceInDays, parseISO } from "date-fns"

function Reorder() {
  const { params, setParams } = useListParams({ sort: "estimatedReorderDate" })
  const list = reorderSuggestions.useList(params)
  const br = branches.useList({ limit: 100 })
  const dismiss = reorderSuggestions.useAction("dismiss", { success: "Suggestion hidden" })
  const bulk = useBulkAddToCart()
  const [qty, setQty] = useState<Record<string, number>>({})
  const [useBest, setUseBest] = useState<Record<string, boolean>>({})

  return (
    <>
      <div className="mb-4 rounded-lg border bg-accent/40 p-3 text-sm"><Sparkles className="mr-1 inline size-4 text-primary" /> Suggestions are based on your purchase frequency and current stock. <b>Nothing is ordered automatically</b> — review, adjust quantities and add to cart.</div>
      <DataToolbar params={params} setParams={setParams} searchPlaceholder="Search products…" filters={[
        { key: "branchId", label: "Branch", options: (br.data?.items ?? []).map((b) => ({ value: b.id, label: b.name })) },
        { key: "dueWithin", label: "Due", options: [{ value: "7", label: "Within 7 days" }, { value: "14", label: "Within 14 days" }, { value: "30", label: "Within 30 days" }] },
        { key: "confidence", label: "Confidence", options: [{ value: "high", label: "High" }, { value: "medium", label: "Medium" }, { value: "low", label: "Low" }] },
      ]} />
      <DataTable
        query={list}
        params={params}
        setParams={setParams}
        selectable
        bulkActions={(rows, clear) => (
          <Button size="sm" disabled={bulk.isPending} onClick={() => bulk.mutate(rows.map((r) => ({ productId: useBest[r.id] && r.bestOffer ? r.bestOffer.productId : r.product.id, quantity: qty[r.id] ?? r.suggestedQty })), { onSuccess: clear })}>
            <ShoppingCart /> Add {rows.length} to cart
          </Button>
        )}
        columns={[
          { key: "p", header: "Product", cell: (r) => <div className="min-w-48"><Link href={`/products/${r.product.slug}`} className="font-medium hover:underline">{r.product.name}</Link><p className="text-xs text-muted-foreground">{r.product.genericName} · {r.product.strength} · {r.branch.name}</p></div> },
          { key: "f", header: "Pattern", hideOnMobile: true, cell: (r) => <div className="text-xs"><p>Bought {num(r.timesPurchased)}× · every ~{num(r.avgIntervalDays)} days</p><p className="text-muted-foreground">Last {date(r.lastPurchasedAt)} from {r.lastSupplier.name}</p></div> },
          { key: "d", header: "Reorder by", sort: "estimatedReorderDate", cell: (r) => { const d = differenceInDays(parseISO(r.estimatedReorderDate), new Date()); return <span className={cn("tabular-nums", d <= 3 && "font-medium text-amber-700", d < 0 && "text-destructive")}>{date(r.estimatedReorderDate)}<span className="block text-xs">{d < 0 ? "Overdue" : `in ${d} days`}</span></span> } },
          { key: "s", header: "Stock", align: "right", hideOnMobile: true, cell: (r) => num(r.currentStock) },
          { key: "q", header: "Qty", cell: (r) => <Input type="number" min={1} className="h-8 w-24" aria-label={`Quantity for ${r.product.name}`} value={qty[r.id] ?? r.suggestedQty} onChange={(e) => setQty((x) => ({ ...x, [r.id]: Number(e.target.value) }))} /> },
          { key: "lp", header: "Last price", align: "right", cell: (r) => money(r.lastUnitPrice) },
          {
            key: "o", header: "Best current offer", cell: (r) => r.bestOffer ? (
              <label className="flex items-start gap-2 text-xs">
                <Checkbox checked={!!useBest[r.id]} onCheckedChange={(c) => setUseBest((x) => ({ ...x, [r.id]: !!c }))} aria-label="Use best offer" />
                <span><b className={cn("tabular-nums", r.bestOffer.unitPrice < r.lastUnitPrice && "text-emerald-700")}>{money(r.bestOffer.unitPrice)}</b> · {r.bestOffer.supplier.name}{r.bestOffer.offerLabel && <span className="block text-emerald-700">{r.bestOffer.offerLabel}</span>}<span className="block text-muted-foreground">{r.offersCount} offers</span></span>
              </label>
            ) : "—",
          },
          { key: "c", header: "Confidence", hideOnMobile: true, cell: (r) => <StatusBadge tone={r.confidence === "high" ? "success" : r.confidence === "medium" ? "info" : "neutral"} label={r.confidence} /> },
          { key: "x", header: <span className="sr-only">Hide</span>, align: "right", cell: (r) => <Button variant="ghost" size="icon" aria-label="Hide suggestion" onClick={() => dismiss.mutate({ id: r.id })}><EyeOff /></Button> },
        ]}
        empty={{ title: "No reorder suggestions yet", description: "Suggestions appear after a few repeat purchases." }}
      />
    </>
  )
}

export default function ReorderPage() {
  return <><PageHeader title="Smart reorder" description="Frequently purchased products, estimated reorder dates and suggested quantities." /><Suspense><Reorder /></Suspense></>
}
