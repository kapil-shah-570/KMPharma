"use client"

import { Suspense } from "react"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { DataTable } from "@/components/data-table/data-table"
import { DataToolbar, opts } from "@/components/data-table/toolbar"
import { ExportButton } from "@/components/data-table/export-button"
import { payments } from "@/features/finance/api"
import { useListParams } from "@/hooks/use-list-params"
import { date, humanize, money } from "@/lib/format"

function Payments() {
  const { params, setParams } = useListParams({ sort: "-receivedAt" })
  const list = payments.useList(params)
  return (
    <>
      <PageHeader title="Payments" description="Payments received from buyers, from the gateway or recorded manually against invoices." />
      <DataToolbar params={params} setParams={setParams} searchPlaceholder="Search reference, invoice or buyer…" filters={[
        { key: "method", label: "Method", options: opts(["bank_transfer", "card", "wallet", "cheque", "cash", "gateway"]) },
        { key: "status", label: "Status", options: opts(["pending", "completed", "failed", "refunded"]) },
      ]} dateFilter={{ label: "Received" }}>
        <ExportButton onExport={(f) => payments.exportFile(params, f)} />
      </DataToolbar>
      <DataTable
        query={list}
        params={params}
        setParams={setParams}
        columns={[
          { key: "r", header: "Reference", cell: (p) => <span className="font-mono text-sm">{p.reference}</span> },
          { key: "d", header: "Received", sort: "receivedAt", cell: (p) => date(p.receivedAt) },
          { key: "b", header: "Buyer", cell: (p) => p.buyer.name },
          { key: "i", header: "Invoice", hideOnMobile: true, cell: (p) => p.invoice?.number ?? "—" },
          { key: "m", header: "Method", hideOnMobile: true, cell: (p) => humanize(p.method) },
          { key: "a", header: "Amount", sort: "amount", align: "right", cell: (p) => <span className="font-medium tabular-nums">{money(p.amount)}</span> },
          { key: "s", header: "Status", cell: (p) => <StatusBadge status={p.status} /> },
        ]}
        empty={{ title: "No payments yet" }}
      />
    </>
  )
}

export default function PaymentsPage() {
  return <Suspense><Payments /></Suspense>
}
