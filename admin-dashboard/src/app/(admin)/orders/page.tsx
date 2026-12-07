"use client"

import { Suspense } from "react"
import Link from "next/link"
import { PauseCircle } from "lucide-react"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { DataTable } from "@/components/data-table/data-table"
import { DataToolbar, opts } from "@/components/data-table/toolbar"
import { ExportButton } from "@/components/data-table/export-button"
import { orders } from "@/features/admin/orders"
import { useListParams } from "@/hooks/use-list-params"
import { dateTime, money, num } from "@/lib/format"
import { BUYER_TYPE_LABELS } from "@/lib/permissions"

function Orders() {
  const { params, setParams } = useListParams({ sort: "-placedAt" })
  const list = orders.useList(params)
  return (
    <>
      <DataToolbar params={params} setParams={setParams} searchPlaceholder="Order, sub-order, PO, buyer, seller…" filters={[
        { key: "status", label: "Status", options: opts(["pending", "confirmed", "processing", "partially_fulfilled", "shipped", "delivered", "completed", "cancelled", "disputed"]) },
        { key: "paymentStatus", label: "Payment", options: opts(["unpaid", "partially_paid", "paid", "credit", "refunded", "failed"]) },
        { key: "cancellation", label: "Cancellation", options: [{ value: "requested", label: "Requested" }] },
        { key: "onHold", label: "Hold", options: [{ value: "true", label: "On hold" }] },
        { key: "controlled", label: "Contents", options: [{ value: "true", label: "Contains controlled / narcotic" }] },
      ]} dateFilter={{ label: "Placed" }}>
        <ExportButton onExport={(f) => orders.exportFile(params, f)} />
      </DataToolbar>
      <DataTable query={list} params={params} setParams={setParams} rowHref={(o) => `/orders/${o.id}`} columns={[
        { key: "n", header: "Master order", sort: "number", cell: (o) => <div><Link href={`/orders/${o.id}`} className="inline-flex items-center gap-1 font-medium hover:underline">{o.number}{o.onHold && <PauseCircle className="size-3.5 text-amber-600" aria-label="On hold" />}</Link><p className="text-xs text-muted-foreground">{dateTime(o.placedAt)}{o.poNumber ? ` · ${o.poNumber}` : ""}</p></div> },
        { key: "b", header: "Buyer", cell: (o) => <div><Link href={`/buyers/${o.buyer.id}`} className="hover:underline">{o.buyer.name}</Link><p className="text-xs text-muted-foreground">{BUYER_TYPE_LABELS[o.buyer.type]}</p></div> },
        { key: "s", header: "Sellers", hideOnMobile: true, cell: (o) => <span className="text-xs">{num(o.subOrders.length)} sub-order(s): {o.subOrders.map((s) => s.seller.name).join(", ")}</span> },
        { key: "t", header: "Total", align: "right", sort: "total", cell: (o) => <span className="font-medium tabular-nums">{money(o.total, o.currency)}</span> },
        { key: "p", header: "Payment", cell: (o) => <StatusBadge status={o.paymentStatus} /> },
        { key: "st", header: "Status", cell: (o) => <StatusBadge status={o.status} /> },
      ]} empty={{ title: "No orders match" }} />
    </>
  )
}

export default function OrdersPage() { return <><PageHeader title="Orders" description="Master orders and seller sub-orders across the marketplace." /><Suspense><Orders /></Suspense></> }
