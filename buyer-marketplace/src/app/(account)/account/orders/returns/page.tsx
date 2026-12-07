"use client"

import { Suspense } from "react"
import Link from "next/link"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { DataTable } from "@/components/data-table/data-table"
import { DataToolbar, opts } from "@/components/data-table/toolbar"
import { returns } from "@/features/orders/api"
import { useListParams } from "@/hooks/use-list-params"
import { dateTime, humanize, num } from "@/lib/format"

function Returns() {
  const { params, setParams } = useListParams({ sort: "-createdAt" })
  const list = returns.useList(params)
  return (
    <>
      <PageHeader title="Returns & replacements" description="Requests are raised from the order page and reviewed by each supplier." />
      <DataToolbar params={params} setParams={setParams} searchPlaceholder="Request or order number…" filters={[{ key: "type", label: "Type", options: opts(["return", "replacement"]) }, { key: "status", label: "Status", options: opts(["requested", "approved", "rejected", "received", "refunded", "replaced"]) }]} />
      <DataTable query={list} params={params} setParams={setParams} columns={[
        { key: "n", header: "Request", cell: (r) => <div><p className="font-medium">{r.number}</p><p className="text-xs text-muted-foreground">{dateTime(r.createdAt)}</p></div> },
        { key: "o", header: "Order", cell: (r) => <Link href={`/account/orders/${r.order.id}`} className="hover:underline">{r.order.number}</Link> },
        { key: "s", header: "Supplier", hideOnMobile: true, cell: (r) => r.supplier.name },
        { key: "t", header: "Type", cell: (r) => humanize(r.type) },
        { key: "i", header: "Items", hideOnMobile: true, cell: (r) => <div className="text-xs">{r.items.map((i) => <p key={i.orderItemId}>{i.productName} × {num(i.quantity)} — {i.reason}</p>)}</div> },
        { key: "st", header: "Status", cell: (r) => <StatusBadge status={r.status} /> },
      ]} empty={{ title: "No return requests" }} />
    </>
  )
}

export default function ReturnsPage() { return <Suspense><Returns /></Suspense> }
