"use client"

import { Suspense } from "react"
import Link from "next/link"
import { AlertTriangle, Boxes, Package, ShieldAlert, SlidersHorizontal, Wallet } from "lucide-react"
import { Button } from "@/components/ui/button"
import { PageHeader } from "@/components/common/page-header"
import { StatCard } from "@/components/common/stat-card"
import { StatusBadge } from "@/components/common/status-badge"
import { Can } from "@/components/common/can"
import { DataTable, type Column } from "@/components/data-table/data-table"
import { DataToolbar, opts } from "@/components/data-table/toolbar"
import { ExportButton } from "@/components/data-table/export-button"
import { batches, useInventorySummary, warehouses } from "@/features/inventory/api"
import { ReceiveStockDialog } from "@/features/inventory/receive-stock-dialog"
import { AdjustStockDialog } from "@/features/inventory/adjust-stock-dialog"
import { ExpiryCell } from "@/features/inventory/expiry-cell"
import { useListParams } from "@/hooks/use-list-params"
import { date, money, num } from "@/lib/format"
import { PERMISSIONS } from "@/lib/permissions"
import type { Batch } from "@/types/domain"

function Inventory() {
  const { params, setParams } = useListParams({ sort: "expiresAt" })
  const list = batches.useList(params)
  const summary = useInventorySummary({ warehouseId: params.warehouseId as string | undefined })
  const whs = warehouses.useList({ limit: 100 })
  const s = summary.data

  const columns: Column<Batch>[] = [
    { key: "product", header: "Product", cell: (b) => <div className="min-w-44"><Link href={`/products/${b.product.id}`} className="font-medium hover:underline">{b.product.name}</Link><p className="font-mono text-xs text-muted-foreground">{b.product.sku}</p></div> },
    { key: "batch", header: "Batch", sort: "batchNumber", cell: (b) => <Link href={`/inventory/batches/${b.id}`} className="font-mono text-sm hover:underline">{b.batchNumber}</Link> },
    { key: "wh", header: "Warehouse", hideOnMobile: true, cell: (b) => b.warehouse.name },
    { key: "mfg", header: "Mfg date", hideOnMobile: true, cell: (b) => date(b.manufacturedAt) },
    { key: "exp", header: "Expiry", sort: "expiresAt", cell: (b) => <ExpiryCell expiresAt={b.expiresAt} days={b.daysToExpiry} /> },
    { key: "qty", header: "On hand", sort: "quantity", align: "right", hideOnMobile: true, cell: (b) => <span className="tabular-nums">{num(b.quantity)}</span> },
    // Backend computes `available` as 0 for non-sellable statuses; UI mirrors that defensively.
    { key: "avail", header: "Available", sort: "available", align: "right", cell: (b) => <span className="font-semibold tabular-nums">{num(b.status === "available" ? b.available : 0)}</span> },
    { key: "res", header: "Reserved", align: "right", hideOnMobile: true, cell: (b) => <span className="tabular-nums">{num(b.reserved)}</span> },
    { key: "q", header: "Quar./Dmg", align: "right", hideOnMobile: true, cell: (b) => <span className="tabular-nums text-muted-foreground">{num(b.quarantined)} / {num(b.damaged)}</span> },
    { key: "status", header: "Status", cell: (b) => <StatusBadge status={b.status} /> },
    {
      key: "actions", header: <span className="sr-only">Actions</span>, align: "right",
      cell: (b) => (
        <Can permission={PERMISSIONS.inventoryWrite}>
          <AdjustStockDialog batch={b} trigger={<Button variant="ghost" size="sm"><SlidersHorizontal /> Adjust</Button>} />
        </Can>
      ),
    },
  ]

  return (
    <>
      <PageHeader
        title="Inventory"
        description="Batch-level stock across warehouses. Allocation follows FEFO (first-expiry, first-out). Recalled, expired and quarantined stock is never sellable."
        actions={
          <>
            <Button asChild variant="outline"><Link href="/inventory/transfers">Transfers</Link></Button>
            <Can permission={PERMISSIONS.inventoryWrite}><ReceiveStockDialog /></Can>
          </>
        }
      />
      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <StatCard label="Available units" value={num(s?.availableUnits)} icon={Boxes} loading={summary.isLoading} hint={s ? `${num(s.reservedUnits)} reserved` : undefined} />
        <StatCard label="Stock value" value={money(s?.stockValue)} icon={Wallet} loading={summary.isLoading} />
        <StatCard label="Low stock SKUs" value={num(s?.lowStock)} icon={Package} tone="warning" loading={summary.isLoading} href="/inventory/alerts?type=low_stock" />
        <StatCard label="Near-expiry batches" value={num(s?.nearExpiry)} icon={AlertTriangle} tone="warning" loading={summary.isLoading} href="/inventory/alerts?type=near_expiry" />
        <StatCard label="Quarantined units" value={num(s?.quarantinedUnits)} icon={ShieldAlert} tone="danger" loading={summary.isLoading} href="/inventory?status=quarantined" />
      </div>
      <DataToolbar
        params={params}
        setParams={setParams}
        searchPlaceholder="Search product, SKU or batch…"
        filters={[
          { key: "warehouseId", label: "Warehouse", options: (whs.data?.items ?? []).map((w) => ({ value: w.id, label: w.name })) },
          { key: "status", label: "Status", options: opts(["available", "quarantined", "recalled", "expired", "damaged"]) },
          { key: "expiryWithin", label: "Expiry", options: [{ value: "30", label: "Within 30 days" }, { value: "90", label: "Within 90 days" }, { value: "180", label: "Within 180 days" }] },
        ]}
      >
        <ExportButton onExport={(f) => batches.exportFile(params, f)} />
      </DataToolbar>
      <DataTable columns={columns} query={list} params={params} setParams={setParams} rowHref={(b) => `/inventory/batches/${b.id}`} empty={{ title: "No stock yet", description: "Receive stock to create your first batch." }} />
    </>
  )
}

export default function InventoryPage() {
  return <Suspense><Inventory /></Suspense>
}
