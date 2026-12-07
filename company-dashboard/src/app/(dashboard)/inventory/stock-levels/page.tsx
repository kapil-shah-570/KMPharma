"use client"

import { Suspense, useState } from "react"
import Link from "next/link"
import { AlertTriangle, Boxes, ClipboardList, PackageX, Pencil } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Can } from "@/components/common/can"
import { PageHeader } from "@/components/common/page-header"
import { StatCard } from "@/components/common/stat-card"
import { StatusBadge } from "@/components/common/status-badge"
import { DataTable } from "@/components/data-table/data-table"
import { DataToolbar } from "@/components/data-table/toolbar"
import { ReceiveStockDialog } from "@/features/inventory/receive-stock-dialog"
import { stockLevels, useSetThreshold, type StockLevel, type StockSummary } from "@/features/inventory/stock-levels"
import { useListParams } from "@/hooks/use-list-params"
import { num } from "@/lib/format"
import { PERMISSIONS } from "@/lib/permissions"
import { cn } from "@/lib/utils"

const LEVEL = { out: { tone: "danger", label: "Out of stock" }, low: { tone: "warning", label: "Low" }, ok: { tone: "success", label: "OK" } } as const

function ThresholdDialog({ row }: { row: StockLevel }) {
  const [open, setOpen] = useState(false)
  const [value, setValue] = useState(String(row.threshold))
  const save = useSetThreshold()
  const n = Number(value)
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (o) setValue(String(row.threshold)) }}>
      <DialogTrigger asChild><Button variant="ghost" size="sm" className="h-7 gap-1 px-2 tabular-nums" aria-label={`Change threshold for ${row.name}`}>{num(row.threshold)} <Pencil className="size-3" /></Button></DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Low-stock threshold</DialogTitle>
          <DialogDescription>{row.name} is flagged, and added to the daily reorder report, when sellable stock drops below this number. Default is 10.</DialogDescription>
        </DialogHeader>
        <div className="space-y-2"><Label htmlFor="thr">Units</Label><Input id="thr" type="number" min={1} max={1000000} value={value} onChange={(e) => setValue(e.target.value)} /></div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
          <Button disabled={save.isPending || !Number.isInteger(n) || n < 1} onClick={() => save.mutate({ productId: row.productId, threshold: n }, { onSuccess: () => setOpen(false) })}>Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function StockLevels() {
  const { params, setParams } = useListParams({ level: "attention", sort: "urgency" })
  const list = stockLevels.useList(params)
  const summary = (list.data?.meta as { summary?: StockSummary } | undefined)?.summary
  const tab = (level: string) => setParams({ ...params, level }, { resetPage: true })
  return (
    <>
      <PageHeader
        title="Stock levels"
        description="Every product's sellable stock, units waiting in open orders, and what to reorder. Items below their threshold (default 10) appear in the daily reorder report."
        actions={<div className="flex flex-wrap gap-2"><Button asChild variant="outline"><Link href="/inventory/reports"><ClipboardList /> Daily reports</Link></Button><Can permission={PERMISSIONS.inventoryWrite}><ReceiveStockDialog /></Can></div>}
      />
      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Products tracked" value={num(summary?.products)} icon={Boxes} loading={list.isLoading} />
        <StatCard label="Out of stock" value={num(summary?.out)} icon={PackageX} tone={summary?.out ? "danger" : "default"} loading={list.isLoading} />
        <StatCard label="Running low" value={num(summary?.low)} icon={AlertTriangle} tone={summary?.low ? "warning" : "default"} loading={list.isLoading} />
        <StatCard label="Units pending in orders" value={num(summary?.pendingUnits)} icon={ClipboardList} loading={list.isLoading} />
      </div>
      <div className="mb-3 flex flex-wrap gap-2" role="tablist" aria-label="Filter by stock status">
        {[["attention", "Needs attention"], ["out", "Out of stock"], ["low", "Low"], ["ok", "OK"], ["all", "All products"]].map(([k, l]) => (
          <Button key={k} role="tab" aria-selected={(params.level ?? "attention") === k} size="sm" variant={(params.level ?? "attention") === k ? "default" : "outline"} onClick={() => tab(k)}>{l}</Button>
        ))}
      </div>
      <DataToolbar params={params} setParams={setParams} searchPlaceholder="Search product or SKU…" filters={[{ key: "sort", label: "Sort", options: [{ value: "urgency", label: "Most urgent" }, { value: "-pendingOrders", label: "Most pending" }, { value: "available", label: "Least available" }, { value: "name", label: "Name" }] }]} />
      <DataTable
        query={list}
        params={params}
        setParams={setParams}
        columns={[
          { key: "p", header: "Product", cell: (r) => <div><Link href={`/products/${r.productId}`} className="font-medium hover:underline">{r.name}</Link><p className="text-xs text-muted-foreground">{r.sku}{r.strength ? ` · ${r.strength}` : ""}</p></div> },
          { key: "st", header: "Status", cell: (r) => <StatusBadge tone={LEVEL[r.level].tone} label={LEVEL[r.level].label} /> },
          { key: "a", header: "Available", align: "right", cell: (r) => <b className={cn("tabular-nums", r.level === "out" && "text-destructive", r.level === "low" && "text-amber-700 dark:text-amber-400")}>{num(r.available)}</b> },
          { key: "po", header: "Pending in orders", align: "right", cell: (r) => <span className="tabular-nums">{num(r.pendingOrders)}{r.openOrders ? <span className="block text-xs text-muted-foreground">{r.openOrders} order(s)</span> : null}</span> },
          { key: "oh", header: "On hand", align: "right", hideOnMobile: true, cell: (r) => <span className="tabular-nums">{num(r.onHand)}</span> },
          { key: "rs", header: "Reserved", align: "right", hideOnMobile: true, cell: (r) => <span className="tabular-nums">{num(r.reserved)}</span> },
          { key: "t", header: "Threshold", align: "right", cell: (r) => <Can permission={PERMISSIONS.productsWrite} fallback={<span className="tabular-nums">{num(r.threshold)}</span>}><ThresholdDialog row={r} /></Can> },
          { key: "re", header: "Suggested reorder", align: "right", cell: (r) => (r.suggestedReorder ? <b className="tabular-nums">{num(r.suggestedReorder)}</b> : <span className="text-muted-foreground">—</span>) },
        ]}
        empty={{ title: params.level === "attention" ? "Everything is well stocked" : "No products match", description: params.level === "attention" ? "No product is below its threshold right now." : undefined }}
      />
    </>
  )
}

export default function StockLevelsPage() {
  return <Suspense><StockLevels /></Suspense>
}
