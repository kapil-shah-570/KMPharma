"use client"

import { Suspense, useState } from "react"
import Link from "next/link"
import { Snowflake, Thermometer } from "lucide-react"
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { Timeline } from "@/components/shared/timeline"
import { DataTable } from "@/components/data-table/data-table"
import { DataToolbar, opts } from "@/components/data-table/toolbar"
import { ExportButton } from "@/components/data-table/export-button"
import { shipments } from "@/features/admin/logistics"
import { useListParams } from "@/hooks/use-list-params"
import { dateTime } from "@/lib/format"
import type { AdminShipment } from "@/types/domain"

function Shipments() {
  const { params, setParams } = useListParams({ sort: "-createdAt" })
  const list = shipments.useList(params)
  const [open, setOpen] = useState<AdminShipment>()
  return (
    <>
      <DataToolbar params={params} setParams={setParams} searchPlaceholder="Shipment, tracking, sub-order, seller…" filters={[
        { key: "status", label: "Status", options: opts(["created", "picked", "in_transit", "out_for_delivery", "delivered", "failed", "returned"]) },
        { key: "coldChain", label: "Cold chain", options: [{ value: "true", label: "Cold chain" }] },
        { key: "hasExcursion", label: "Excursions", options: [{ value: "true", label: "Has excursions" }] },
        { key: "delayed", label: "Delay", options: [{ value: "true", label: "Delayed" }] },
      ]} dateFilter={{}}>
        <ExportButton onExport={(f) => shipments.exportFile(params, f)} />
      </DataToolbar>
      <DataTable query={list} params={params} setParams={setParams} columns={[
        { key: "n", header: "Shipment", cell: (s) => <button type="button" className="inline-flex items-center gap-1 font-medium text-primary hover:underline" onClick={() => setOpen(s)}>{s.number}{s.coldChain && <Snowflake className="size-3.5 text-brand-600" aria-label="Cold chain" />}</button> },
        { key: "o", header: "Sub-order", cell: (s) => <Link href={`/orders?search=${s.subOrder.number}`} className="hover:underline">{s.subOrder.number}</Link> },
        { key: "p", header: "Seller → buyer", hideOnMobile: true, cell: (s) => <span className="text-xs">{s.seller.name} → {s.buyer.name}</span> },
        { key: "c", header: "Carrier", hideOnMobile: true, cell: (s) => <div className="text-xs">{s.partner?.name ?? "Seller fleet"}<p className="font-mono text-muted-foreground">{s.trackingNumber}</p></div> },
        { key: "e", header: "Excursions", align: "right", cell: (s) => (s.excursions ? <span className="inline-flex items-center gap-1 font-medium text-destructive"><Thermometer className="size-3.5" />{s.excursions}</span> : "—") },
        { key: "d", header: "Created", hideOnMobile: true, cell: (s) => dateTime(s.createdAt) },
        { key: "st", header: "Status", cell: (s) => <StatusBadge status={s.status} /> },
      ]} empty={{ title: "No shipments" }} />
      <Sheet open={!!open} onOpenChange={(o) => !o && setOpen(undefined)}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-md">
          <SheetHeader><SheetTitle>Tracking — {open?.number}</SheetTitle></SheetHeader>
          <div className="px-4 pb-6">{open && <Timeline entries={[...open.events].reverse().map((e, i) => ({ id: String(i), title: e.status, note: e.note, meta: e.location, createdAt: e.createdAt, tone: e.status === "delivered" ? "success" : e.status === "failed" ? "danger" : "default" }))} />}</div>
        </SheetContent>
      </Sheet>
    </>
  )
}

export default function LogisticsPage() { return <><PageHeader title="Shipments" description="Marketplace-wide delivery monitoring." /><Suspense><Shipments /></Suspense></> }
