"use client"

import { Suspense } from "react"
import Link from "next/link"
import { RotateCcw } from "lucide-react"
import { Button } from "@/components/ui/button"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { DataTable } from "@/components/data-table/data-table"
import { DataToolbar, opts } from "@/components/data-table/toolbar"
import { ExportButton } from "@/components/data-table/export-button"
import { ORDER_STATUSES, orders } from "@/features/orders/api"
import { useBulkAddToCart } from "@/features/cart/api"
import { branches } from "@/features/organization/api"
import { useListParams } from "@/hooks/use-list-params"
import { dateTime, money, num } from "@/lib/format"

function Orders() {
  const { params, setParams } = useListParams({ sort: "-placedAt" })
  const list = orders.useList(params)
  const br = branches.useList({ limit: 100 })
  const bulk = useBulkAddToCart()
  return (
    <>
      <DataToolbar params={params} setParams={setParams} searchPlaceholder="Order, PO number, supplier or product…" filters={[
        { key: "status", label: "Status", options: opts(ORDER_STATUSES) },
        { key: "paymentStatus", label: "Payment", options: opts(["unpaid", "partially_paid", "paid", "credit", "refunded"]) },
        { key: "branchId", label: "Branch", options: (br.data?.items ?? []).map((b) => ({ value: b.id, label: b.name })) },
      ]} dateFilter={{ label: "Placed" }}>
        <ExportButton onExport={(f) => orders.exportFile(params, f)} />
      </DataToolbar>
      <DataTable
        query={list}
        params={params}
        setParams={setParams}
        rowHref={(o) => `/account/orders/${o.id}`}
        columns={[
          { key: "n", header: "Order", sort: "number", cell: (o) => <div><Link href={`/account/orders/${o.id}`} className="font-medium hover:underline">{o.number}</Link><p className="text-xs text-muted-foreground">{dateTime(o.placedAt)}{o.poNumber ? ` · ${o.poNumber}` : ""}</p></div> },
          { key: "s", header: "Supplier", cell: (o) => o.supplier.name },
          { key: "b", header: "Branch", hideOnMobile: true, cell: (o) => o.branch.name },
          { key: "i", header: "Items", align: "right", hideOnMobile: true, cell: (o) => num(o.items.length) },
          { key: "sh", header: "Shipments", hideOnMobile: true, cell: (o) => o.shipments.length ? `${o.shipments.filter((s) => s.status === "delivered").length}/${o.shipments.length} delivered` : "—" },
          { key: "t", header: "Total", sort: "total", align: "right", cell: (o) => <span className="font-medium tabular-nums">{money(o.total, o.currency)}</span> },
          { key: "st", header: "Status", cell: (o) => <StatusBadge status={o.status} /> },
          { key: "r", header: <span className="sr-only">Repeat</span>, align: "right", cell: (o) => o.actions.reorder && <Button size="sm" variant="ghost" disabled={bulk.isPending} onClick={() => bulk.mutate(o.items.map((i) => ({ productId: i.product.id, quantity: i.quantity })))}><RotateCcw /> Repeat</Button> },
        ]}
        empty={{ title: "No orders yet", action: <Button asChild><Link href="/search">Browse products</Link></Button> }}
      />
    </>
  )
}

export default function OrdersPage() {
  return (
    <>
      <PageHeader title="Orders" description="Supplier-wise orders from all your checkouts." actions={<><Button asChild variant="outline"><Link href="/account/orders/returns">Returns</Link></Button><Button asChild variant="outline"><Link href="/account/orders/disputes">Disputes</Link></Button></>} />
      <Suspense><Orders /></Suspense>
    </>
  )
}
