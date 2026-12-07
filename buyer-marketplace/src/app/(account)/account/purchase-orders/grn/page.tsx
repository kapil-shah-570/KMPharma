"use client"

import { Suspense } from "react"
import Link from "next/link"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { DataTable } from "@/components/data-table/data-table"
import { DataToolbar } from "@/components/data-table/toolbar"
import { goodsReceipts } from "@/features/purchase-orders/api"
import { useListParams } from "@/hooks/use-list-params"
import { dateTime, num } from "@/lib/format"

function GRNs() {
  const { params, setParams } = useListParams({ sort: "-receivedAt" })
  const list = goodsReceipts.useList(params)
  return (
    <>
      <PageHeader title="Goods received notes" description="Record receipts from the order page when a shipment is delivered." />
      <DataToolbar params={params} setParams={setParams} searchPlaceholder="GRN, PO, order or batch…" dateFilter={{ label: "Received" }} />
      <DataTable query={list} params={params} setParams={setParams} columns={[
        { key: "n", header: "GRN", cell: (g) => <div><p className="font-medium">{g.number}</p><p className="text-xs text-muted-foreground">{dateTime(g.receivedAt)} · {g.receivedBy.name}</p></div> },
        { key: "o", header: "Order / PO", cell: (g) => <div><Link href={`/account/orders/${g.order.id}`} className="hover:underline">{g.order.number}</Link>{g.purchaseOrder && <p className="text-xs"><Link href={`/account/purchase-orders/${g.purchaseOrder.id}`} className="text-muted-foreground hover:underline">{g.purchaseOrder.number}</Link></p>}</div> },
        { key: "s", header: "Supplier", hideOnMobile: true, cell: (g) => g.supplier.name },
        { key: "b", header: "Branch", hideOnMobile: true, cell: (g) => g.branch.name },
        { key: "q", header: "Accepted / rejected", align: "right", cell: (g) => { const acc = g.items.reduce((s, i) => s + i.acceptedQty, 0); const rej = g.items.reduce((s, i) => s + i.rejectedQty, 0); return <span className="tabular-nums">{num(acc)}{rej > 0 && <span className="text-destructive"> / {num(rej)}</span>}</span> } },
        { key: "i", header: "Inventory", cell: (g) => g.addedToInventory ? <StatusBadge tone="success" label="Added" /> : <StatusBadge label="Not added" /> },
      ]} empty={{ title: "No goods received yet" }} />
    </>
  )
}

export default function GRNPage() { return <Suspense><GRNs /></Suspense> }
