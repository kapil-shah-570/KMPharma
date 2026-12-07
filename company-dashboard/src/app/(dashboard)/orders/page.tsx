"use client"

import { Suspense } from "react"
import Link from "next/link"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { DataTable, type Column } from "@/components/data-table/data-table"
import { DataToolbar, opts } from "@/components/data-table/toolbar"
import { ExportButton } from "@/components/data-table/export-button"
import { Button } from "@/components/ui/button"
import { ORDER_STATUSES, orders } from "@/features/orders/api"
import { useListParams } from "@/hooks/use-list-params"
import { dateTime, money, num } from "@/lib/format"
import type { Order } from "@/types/domain"

function OrdersTable() {
  const { params, setParams } = useListParams({ sort: "-placedAt" })
  const list = orders.useList(params)
  const columns: Column<Order>[] = [
    { key: "n", header: "Order", sort: "number", cell: (o) => <div><Link href={`/orders/${o.id}`} className="font-medium hover:underline">{o.number}</Link><p className="text-xs text-muted-foreground">{dateTime(o.placedAt)}</p></div> },
    { key: "b", header: "Buyer", cell: (o) => <div><p className="font-medium">{o.buyer.name}</p><p className="text-xs capitalize text-muted-foreground">{o.buyer.type}</p></div> },
    { key: "i", header: "Items", align: "right", hideOnMobile: true, cell: (o) => num(o.items.length) },
    { key: "t", header: "Total", sort: "total", align: "right", cell: (o) => <span className="font-medium tabular-nums">{money(o.total, o.currency)}</span> },
    { key: "p", header: "Payment", hideOnMobile: true, cell: (o) => <StatusBadge status={o.paymentStatus} /> },
    { key: "s", header: "Status", cell: (o) => <StatusBadge status={o.status} /> },
  ]
  return (
    <>
      <DataToolbar
        params={params}
        setParams={setParams}
        searchPlaceholder="Search order number or buyer…"
        filters={[
          { key: "status", label: "Status", options: opts(ORDER_STATUSES) },
          { key: "paymentStatus", label: "Payment", options: opts(["unpaid", "partially_paid", "paid", "refunded", "credit"]) },
          { key: "buyerType", label: "Buyer type", options: opts(["pharmacy", "hospital", "clinic", "distributor", "wholesaler"]) },
        ]}
        dateFilter={{ label: "Placed" }}
      >
        <ExportButton onExport={(f) => orders.exportFile(params, f)} />
      </DataToolbar>
      <DataTable columns={columns} query={list} params={params} setParams={setParams} rowHref={(o) => `/orders/${o.id}`} empty={{ title: "No orders found", description: "Incoming orders from verified buyers will appear here in real time." }} />
    </>
  )
}

export default function OrdersPage() {
  return (
    <>
      <PageHeader
        title="Orders"
        description="Confirm, allocate, fulfil and track incoming orders."
        actions={<><Button asChild variant="outline"><Link href="/orders/returns">Returns</Link></Button><Button asChild variant="outline"><Link href="/orders/disputes">Disputes</Link></Button></>}
      />
      <Suspense><OrdersTable /></Suspense>
    </>
  )
}
