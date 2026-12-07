"use client"

import { Suspense } from "react"
import Link from "next/link"
import { AlertTriangle, Boxes, History, PackageX, SlidersHorizontal, Wallet } from "lucide-react"
import { Button } from "@/components/ui/button"
import { PageHeader } from "@/components/common/page-header"
import { StatCard } from "@/components/common/stat-card"
import { StatusBadge } from "@/components/common/status-badge"
import { Can } from "@/components/common/can"
import { DataTable } from "@/components/data-table/data-table"
import { DataToolbar, opts } from "@/components/data-table/toolbar"
import { ExportButton } from "@/components/data-table/export-button"
import { inventory, useInventorySummary } from "@/features/inventory/api"
import { AddStockDialog, AdjustDialog, HistoryDialog } from "@/features/inventory/dialogs"
import { branches } from "@/features/organization/api"
import { useListParams } from "@/hooks/use-list-params"
import { date, money, num } from "@/lib/format"
import { PERMISSIONS } from "@/lib/permissions"
import { cn } from "@/lib/utils"

function Inventory() {
  const { params, setParams } = useListParams({ sort: "expiresAt" })
  const list = inventory.useList(params)
  const sum = useInventorySummary(params.branchId as string | undefined)
  const br = branches.useList({ limit: 100 })
  const s = sum.data
  return (
    <>
      <PageHeader title="Inventory" description="Batch-level stock across your branches. Goods receipts add stock automatically." actions={<><Button asChild variant="outline"><Link href="/account/reorder">Reorder suggestions</Link></Button><Can permission={PERMISSIONS.inventoryWrite}><AddStockDialog /></Can></>} />
      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Units on hand" value={num(s?.units)} icon={Boxes} loading={sum.isLoading} hint={s ? `${num(s.skus)} SKUs` : undefined} />
        <StatCard label="Stock value" value={money(s?.value)} icon={Wallet} loading={sum.isLoading} />
        <StatCard label="Low stock" value={num(s?.lowStock)} icon={PackageX} tone="warning" loading={sum.isLoading} href="/account/inventory?status=low_stock" />
        <StatCard label="Near expiry / expired" value={`${num(s?.nearExpiry)} / ${num(s?.expired)}`} icon={AlertTriangle} tone="danger" loading={sum.isLoading} href="/account/inventory/alerts" />
      </div>
      <DataToolbar params={params} setParams={setParams} searchPlaceholder="Product, generic or batch…" filters={[
        { key: "branchId", label: "Branch", options: (br.data?.items ?? []).map((b) => ({ value: b.id, label: b.name })) },
        { key: "status", label: "Status", options: opts(["ok", "low_stock", "near_expiry", "expired", "out_of_stock"]) },
        { key: "source", label: "Source", options: opts(["marketplace", "manual"]) },
      ]}>
        <ExportButton onExport={(f) => inventory.exportFile(params, f)} />
      </DataToolbar>
      <DataTable query={list} params={params} setParams={setParams} columns={[
        { key: "p", header: "Product", sort: "productName", cell: (i) => <div className="min-w-44"><p className="font-medium">{i.product.name}</p><p className="text-xs text-muted-foreground">{[i.product.genericName, i.product.strength].filter(Boolean).join(" · ")}</p></div> },
        { key: "b", header: "Batch", cell: (i) => <span className="font-mono text-xs">{i.batchNumber}</span> },
        { key: "br", header: "Branch", hideOnMobile: true, cell: (i) => i.branch.name },
        { key: "e", header: "Expiry", sort: "expiresAt", cell: (i) => <span className={cn("tabular-nums", i.daysToExpiry < 0 ? "text-destructive" : i.daysToExpiry <= 90 && "text-amber-700")}>{date(i.expiresAt)}<span className="block text-xs">{i.daysToExpiry < 0 ? "Expired" : `${i.daysToExpiry}d`}</span></span> },
        { key: "q", header: "On hand", sort: "quantity", align: "right", cell: (i) => <span className="font-medium tabular-nums">{num(i.quantity)} <span className="text-xs font-normal text-muted-foreground">{i.unit}</span></span> },
        { key: "r", header: "Reorder at", align: "right", hideOnMobile: true, cell: (i) => num(i.reorderLevel) },
        { key: "s", header: "Supplier", hideOnMobile: true, cell: (i) => i.supplier?.name ?? <span className="text-muted-foreground">Manual</span> },
        { key: "st", header: "Status", cell: (i) => <StatusBadge status={i.status === "ok" ? "available" : i.status} label={i.status === "ok" ? "OK" : undefined} /> },
        { key: "a", header: <span className="sr-only">Actions</span>, align: "right", cell: (i) => (
          <div className="flex justify-end gap-1">
            <HistoryDialog item={i} trigger={<Button variant="ghost" size="icon" aria-label="Purchase history"><History /></Button>} />
            <Can permission={PERMISSIONS.inventoryWrite}><AdjustDialog item={i} trigger={<Button variant="ghost" size="sm"><SlidersHorizontal /> Adjust</Button>} /></Can>
          </div>
        ) },
      ]} empty={{ title: "No inventory yet", description: "Record goods received on delivered orders, or add opening stock." }} />
    </>
  )
}

export default function InventoryPage() { return <Suspense><Inventory /></Suspense> }
