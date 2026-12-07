"use client"

import { Suspense } from "react"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { ConfirmDialog } from "@/components/common/confirm-dialog"
import { Can } from "@/components/common/can"
import { DataTable } from "@/components/data-table/data-table"
import { DataToolbar, opts } from "@/components/data-table/toolbar"
import { excursions } from "@/features/admin/logistics"
import { useListParams } from "@/hooks/use-list-params"
import { dateTime, humanize } from "@/lib/format"
import { PERMISSIONS } from "@/lib/permissions"

function Excursions() {
  const { params, setParams } = useListParams({ status: "open", sort: "-detectedAt" })
  const list = excursions.useList(params)
  const investigate = excursions.useAction("investigate", { success: "Marked as under investigation" })
  const quarantine = excursions.useAction<{ reason: string }>("quarantine", { success: "Buyer instructed to quarantine affected stock" })
  const close = excursions.useAction<{ reason: string }>("close", { success: "Excursion closed" })
  return (
    <>
      <DataToolbar params={params} setParams={setParams} searchPlaceholder="Shipment, seller, product…" filters={[{ key: "status", label: "Status", options: opts(["open", "investigating", "product_quarantined", "closed"]) }]} dateFilter={{}} />
      <DataTable query={list} params={params} setParams={setParams} columns={[
        { key: "s", header: "Shipment", cell: (x) => <Link href={`/logistics?search=${x.shipment.number}`} className="font-medium hover:underline">{x.shipment.number}</Link> },
        { key: "sl", header: "Seller", hideOnMobile: true, cell: (x) => x.seller.name },
        { key: "p", header: "Product", hideOnMobile: true, cell: (x) => x.product ?? "—" },
        { key: "r", header: "Excursion", cell: (x) => <span className="text-sm tabular-nums">Range {x.minTempC}–{x.maxTempC}°C · recorded <b className="text-destructive">{x.recordedMin}–{x.recordedMax}°C</b> for {x.durationMinutes} min</span> },
        { key: "d", header: "Detected", hideOnMobile: true, cell: (x) => dateTime(x.detectedAt) },
        { key: "st", header: "Status", cell: (x) => <div><StatusBadge status={x.status === "product_quarantined" ? "quarantined" : x.status} label={humanize(x.status)} />{x.resolution && <p className="mt-0.5 max-w-48 text-xs text-muted-foreground">{x.resolution}</p>}</div> },
        { key: "a", header: <span className="sr-only">Actions</span>, align: "right", cell: (x) => x.status !== "closed" && (
          <Can permission={PERMISSIONS.logisticsManage}>
            <div className="flex justify-end gap-1">
              {x.status === "open" && <Button size="sm" variant="outline" onClick={() => investigate.mutate({ id: x.id })}>Investigate</Button>}
              {x.status !== "product_quarantined" && <ConfirmDialog title="Instruct quarantine?" description="Buyer is told not to dispense the affected batch pending seller stability assessment." destructive confirmLabel="Quarantine" reasonLabel="Instructions" onConfirm={(r) => quarantine.mutateAsync({ id: x.id, body: { reason: r! } })} trigger={<Button size="sm" variant="ghost">Quarantine</Button>} />}
              <ConfirmDialog title="Close excursion?" confirmLabel="Close" reasonLabel="Outcome (e.g. stability data confirms product OK / stock destroyed)" onConfirm={(r) => close.mutateAsync({ id: x.id, body: { reason: r! } })} trigger={<Button size="sm" variant="ghost">Close</Button>} />
            </div>
          </Can>
        ) },
      ]} empty={{ title: "No temperature excursions" }} />
    </>
  )
}

export default function ExcursionsPage() { return <><PageHeader title="Cold-chain excursions" description="Temperature readings outside the product's storage range during transit." /><Suspense><Excursions /></Suspense></> }
