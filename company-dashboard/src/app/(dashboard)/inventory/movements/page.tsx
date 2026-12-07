"use client"

import { Suspense } from "react"
import Link from "next/link"
import { PageHeader } from "@/components/common/page-header"
import { DataTable } from "@/components/data-table/data-table"
import { DataToolbar, opts } from "@/components/data-table/toolbar"
import { ExportButton } from "@/components/data-table/export-button"
import { movements, warehouses } from "@/features/inventory/api"
import { useListParams } from "@/hooks/use-list-params"
import { dateTime, humanize, num } from "@/lib/format"
import { cn } from "@/lib/utils"

const TYPES = ["receipt", "sale_allocation", "reservation", "reservation_release", "adjustment", "transfer_out", "transfer_in", "damage", "quarantine", "release_quarantine", "return", "recall", "expiry_writeoff"]

function Movements() {
  const { params, setParams } = useListParams({ sort: "-createdAt" })
  const list = movements.useList(params)
  const whs = warehouses.useList({ limit: 100 })
  return (
    <>
      <PageHeader title="Stock movements" description="Immutable ledger of every stock change." />
      <DataToolbar
        params={params}
        setParams={setParams}
        searchPlaceholder="Search product, batch or reference…"
        filters={[
          { key: "type", label: "Type", options: opts(TYPES) },
          { key: "warehouseId", label: "Warehouse", options: (whs.data?.items ?? []).map((w) => ({ value: w.id, label: w.name })) },
        ]}
        dateFilter={{}}
      >
        <ExportButton onExport={(f) => movements.exportFile(params, f)} />
      </DataToolbar>
      <DataTable
        query={list}
        params={params}
        setParams={setParams}
        columns={[
          { key: "d", header: "Date", sort: "createdAt", cell: (m) => dateTime(m.createdAt) },
          { key: "t", header: "Type", cell: (m) => humanize(m.type) },
          { key: "p", header: "Product", cell: (m) => m.product.name },
          { key: "b", header: "Batch", cell: (m) => <Link href={`/inventory/batches/${m.batch.id}`} className="font-mono hover:underline">{m.batch.batchNumber}</Link> },
          { key: "w", header: "Warehouse", hideOnMobile: true, cell: (m) => m.warehouse.name },
          { key: "q", header: "Qty", align: "right", cell: (m) => <span className={cn("tabular-nums", m.quantity < 0 ? "text-destructive" : "text-emerald-700")}>{m.quantity > 0 ? "+" : ""}{num(m.quantity)}</span> },
          { key: "bal", header: "Balance", align: "right", hideOnMobile: true, cell: (m) => num(m.balanceAfter) },
          { key: "r", header: "Reference / reason", hideOnMobile: true, cell: (m) => m.reference?.number ?? m.reason ?? "—" },
          { key: "by", header: "By", hideOnMobile: true, cell: (m) => m.performedBy.name },
        ]}
        empty={{ title: "No stock movements" }}
      />
    </>
  )
}

export default function MovementsPage() {
  return <Suspense><Movements /></Suspense>
}
