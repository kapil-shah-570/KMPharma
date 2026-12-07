"use client"

import { Suspense } from "react"
import Link from "next/link"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { DataTable } from "@/components/data-table/data-table"
import { DataToolbar } from "@/components/data-table/toolbar"
import { ExportButton } from "@/components/data-table/export-button"
import { alerts, warehouses } from "@/features/inventory/api"
import { useListParams } from "@/hooks/use-list-params"
import { ago, date, num } from "@/lib/format"

function Alerts() {
  const { params, setParams } = useListParams({ sort: "-createdAt" })
  const list = alerts.useList(params)
  const whs = warehouses.useList({ limit: 100 })
  return (
    <>
      <PageHeader title="Inventory alerts" description="Low-stock thresholds are configured per product; near-expiry is flagged 90 days before expiry." />
      <DataToolbar
        params={params}
        setParams={setParams}
        searchPlaceholder="Search product…"
        filters={[
          { key: "type", label: "Alert type", options: [{ value: "low_stock", label: "Low stock" }, { value: "near_expiry", label: "Near expiry" }, { value: "expired", label: "Expired" }] },
          { key: "warehouseId", label: "Warehouse", options: (whs.data?.items ?? []).map((w) => ({ value: w.id, label: w.name })) },
        ]}
      >
        <ExportButton onExport={(f) => alerts.exportFile(params, f)} />
      </DataToolbar>
      <DataTable
        query={list}
        params={params}
        setParams={setParams}
        columns={[
          { key: "t", header: "Alert", cell: (a) => <StatusBadge status={a.type} /> },
          { key: "p", header: "Product", cell: (a) => <Link href={`/products/${a.product.id}`} className="font-medium hover:underline">{a.product.name}</Link> },
          { key: "b", header: "Batch", cell: (a) => a.batch ? <Link href={`/inventory/batches/${a.batch.id}`} className="font-mono hover:underline">{a.batch.batchNumber}</Link> : "—" },
          { key: "w", header: "Warehouse", hideOnMobile: true, cell: (a) => a.warehouse?.name ?? "All" },
          { key: "q", header: "Current qty", align: "right", cell: (a) => <span className="tabular-nums">{num(a.currentQty)}{a.threshold !== undefined && <span className="text-muted-foreground"> / {num(a.threshold)}</span>}</span> },
          { key: "e", header: "Expiry", hideOnMobile: true, cell: (a) => a.batch ? `${date(a.batch.expiresAt)}${a.daysToExpiry !== undefined ? ` (${a.daysToExpiry}d)` : ""}` : "—" },
          { key: "c", header: "Raised", hideOnMobile: true, cell: (a) => ago(a.createdAt) },
        ]}
        empty={{ title: "No active alerts", description: "Stock levels and expiry dates look healthy." }}
      />
    </>
  )
}

export default function AlertsPage() {
  return <Suspense><Alerts /></Suspense>
}
