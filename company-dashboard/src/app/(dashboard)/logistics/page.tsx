"use client"

import { Suspense } from "react"
import Link from "next/link"
import { Snowflake } from "lucide-react"
import { Button } from "@/components/ui/button"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { DataTable } from "@/components/data-table/data-table"
import { DataToolbar, opts } from "@/components/data-table/toolbar"
import { ExportButton } from "@/components/data-table/export-button"
import { shipments } from "@/features/logistics/api"
import { warehouses } from "@/features/inventory/api"
import { useListParams } from "@/hooks/use-list-params"
import { dateTime, num } from "@/lib/format"

function Shipments() {
  const { params, setParams } = useListParams({ sort: "-createdAt" })
  const list = shipments.useList(params)
  const whs = warehouses.useList({ limit: 100 })
  return (
    <>
      <DataToolbar params={params} setParams={setParams} searchPlaceholder="Search shipment, order, tracking no…" filters={[
        { key: "status", label: "Status", options: opts(["created", "picked", "in_transit", "out_for_delivery", "delivered", "failed", "returned"]) },
        { key: "warehouseId", label: "Warehouse", options: (whs.data?.items ?? []).map((w) => ({ value: w.id, label: w.name })) },
        { key: "coldChain", label: "Cold chain", options: [{ value: "true", label: "Cold chain only" }] },
      ]} dateFilter={{}}>
        <ExportButton onExport={(f) => shipments.exportFile(params, f)} />
      </DataToolbar>
      <DataTable
        query={list}
        params={params}
        setParams={setParams}
        rowHref={(s) => `/logistics/${s.id}`}
        columns={[
          { key: "n", header: "Shipment", cell: (s) => <div><Link href={`/logistics/${s.id}`} className="inline-flex items-center gap-1 font-medium hover:underline">{s.number} {s.coldChain && <Snowflake className="size-3.5 text-brand-600" aria-label="Cold chain" />}</Link><p className="text-xs text-muted-foreground">{dateTime(s.createdAt)}</p></div> },
          { key: "o", header: "Order", cell: (s) => <Link href={`/orders/${s.order.id}`} className="hover:underline">{s.order.number}</Link> },
          { key: "b", header: "Buyer", hideOnMobile: true, cell: (s) => s.buyer.name },
          { key: "w", header: "From", hideOnMobile: true, cell: (s) => s.warehouse.name },
          { key: "p", header: "Partner / tracking", hideOnMobile: true, cell: (s) => <div><p>{s.deliveryPartner?.name ?? "Own fleet"}</p><p className="font-mono text-xs text-muted-foreground">{s.trackingNumber ?? "—"}</p></div> },
          { key: "q", header: "Units", align: "right", hideOnMobile: true, cell: (s) => num(s.items.reduce((a, i) => a + i.quantity, 0)) },
          { key: "s", header: "Status", cell: (s) => <StatusBadge status={s.status} /> },
        ]}
        empty={{ title: "No shipments", description: "Create shipments from confirmed orders." }}
      />
    </>
  )
}

export default function LogisticsPage() {
  return (
    <>
      <PageHeader title="Shipments & delivery" description="Track deliveries, cold-chain compliance and proof of delivery." actions={<Button asChild variant="outline"><Link href="/logistics/partners">Delivery partners</Link></Button>} />
      <Suspense><Shipments /></Suspense>
    </>
  )
}
