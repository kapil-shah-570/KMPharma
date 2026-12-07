"use client"

import { Suspense } from "react"
import Link from "next/link"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { DataTable } from "@/components/data-table/data-table"
import { DataToolbar, opts } from "@/components/data-table/toolbar"
import { disputes } from "@/features/orders/api"
import { useListParams } from "@/hooks/use-list-params"
import { dateTime } from "@/lib/format"

function Disputes() {
  const { params, setParams } = useListParams({ sort: "-createdAt" })
  const list = disputes.useList(params)
  return (
    <>
      <PageHeader title="Disputes" description="Escalated issues mediated by marketplace support." />
      <DataToolbar params={params} setParams={setParams} searchPlaceholder="Dispute or order number…" filters={[{ key: "status", label: "Status", options: opts(["open", "under_review", "resolved", "escalated", "closed"]) }]} />
      <DataTable query={list} params={params} setParams={setParams} rowHref={(d) => `/account/orders/disputes/${d.id}`} columns={[
        { key: "n", header: "Dispute", cell: (d) => <div><Link href={`/account/orders/disputes/${d.id}`} className="font-medium hover:underline">{d.subject}</Link><p className="text-xs text-muted-foreground">{d.number} · {dateTime(d.createdAt)}</p></div> },
        { key: "o", header: "Order", cell: (d) => d.order.number },
        { key: "s", header: "Supplier", hideOnMobile: true, cell: (d) => d.supplier.name },
        { key: "st", header: "Status", cell: (d) => <StatusBadge status={d.status} /> },
      ]} empty={{ title: "No disputes" }} />
    </>
  )
}

export default function DisputesPage() { return <Suspense><Disputes /></Suspense> }
