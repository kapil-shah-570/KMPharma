"use client"

import { Suspense } from "react"
import { PageHeader } from "@/components/common/page-header"
import { DataTable } from "@/components/data-table/data-table"
import { DataToolbar, opts } from "@/components/data-table/toolbar"
import { ExportButton } from "@/components/data-table/export-button"
import { inventoryMovements } from "@/features/inventory/api"
import { branches } from "@/features/organization/api"
import { useListParams } from "@/hooks/use-list-params"
import { dateTime, humanize, num } from "@/lib/format"
import { cn } from "@/lib/utils"

function Movements() {
  const { params, setParams } = useListParams({ sort: "-createdAt" })
  const list = inventoryMovements.useList(params)
  const br = branches.useList({ limit: 100 })
  return (
    <>
      <PageHeader title="Stock movement history" />
      <DataToolbar params={params} setParams={setParams} searchPlaceholder="Product, batch or reference…" filters={[
        { key: "type", label: "Type", options: opts(["goods_receipt", "dispense", "adjustment_in", "adjustment_out", "transfer_in", "transfer_out", "expired_writeoff", "damaged", "return_to_supplier"]) },
        { key: "branchId", label: "Branch", options: (br.data?.items ?? []).map((b) => ({ value: b.id, label: b.name })) },
      ]} dateFilter={{}}>
        <ExportButton onExport={(f) => inventoryMovements.exportFile(params, f)} />
      </DataToolbar>
      <DataTable query={list} params={params} setParams={setParams} columns={[
        { key: "d", header: "Date", sort: "createdAt", cell: (m) => dateTime(m.createdAt) },
        { key: "t", header: "Type", cell: (m) => humanize(m.type) },
        { key: "p", header: "Product", cell: (m) => <div>{m.item.productName}<p className="font-mono text-xs text-muted-foreground">{m.item.batchNumber}</p></div> },
        { key: "b", header: "Branch", hideOnMobile: true, cell: (m) => m.branch.name },
        { key: "q", header: "Qty", align: "right", cell: (m) => <span className={cn("tabular-nums", m.quantity < 0 ? "text-destructive" : "text-emerald-700")}>{m.quantity > 0 ? "+" : ""}{num(m.quantity)}</span> },
        { key: "bal", header: "Balance", align: "right", hideOnMobile: true, cell: (m) => num(m.balanceAfter) },
        { key: "r", header: "Reference", hideOnMobile: true, cell: (m) => m.reference ?? m.reason ?? "—" },
        { key: "by", header: "By", hideOnMobile: true, cell: (m) => m.performedBy.name },
      ]} empty={{ title: "No movements" }} />
    </>
  )
}

export default function MovementsPage() { return <Suspense><Movements /></Suspense> }
