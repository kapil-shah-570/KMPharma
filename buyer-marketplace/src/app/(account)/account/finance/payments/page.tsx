"use client"

import { Suspense } from "react"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { DataTable } from "@/components/data-table/data-table"
import { DataToolbar, opts } from "@/components/data-table/toolbar"
import { ExportButton } from "@/components/data-table/export-button"
import { payments } from "@/features/finance/api"
import { useListParams } from "@/hooks/use-list-params"
import { dateTime, humanize, money } from "@/lib/format"

function Payments() {
  const { params, setParams } = useListParams({ sort: "-paidAt" })
  const list = payments.useList(params)
  return (
    <>
      <PageHeader title="Payment history" />
      <DataToolbar params={params} setParams={setParams} searchPlaceholder="Reference, invoice or supplier…" filters={[{ key: "status", label: "Status", options: opts(["pending", "completed", "failed", "refunded"]) }]} dateFilter={{}}>
        <ExportButton onExport={(f) => payments.exportFile(params, f)} />
      </DataToolbar>
      <DataTable query={list} params={params} setParams={setParams} columns={[
        { key: "r", header: "Reference", cell: (p) => <span className="font-mono text-sm">{p.reference}</span> },
        { key: "d", header: "Date", sort: "paidAt", cell: (p) => dateTime(p.paidAt) },
        { key: "s", header: "Supplier", cell: (p) => p.supplier.name },
        { key: "i", header: "Invoice", hideOnMobile: true, cell: (p) => p.invoice?.number ?? "—" },
        { key: "m", header: "Method", hideOnMobile: true, cell: (p) => humanize(p.method) },
        { key: "a", header: "Amount", align: "right", cell: (p) => <b className="tabular-nums">{money(p.amount)}</b> },
        { key: "st", header: "Status", cell: (p) => <StatusBadge status={p.status} /> },
      ]} empty={{ title: "No payments yet" }} />
    </>
  )
}
export default function PaymentsPage() { return <Suspense><Payments /></Suspense> }
