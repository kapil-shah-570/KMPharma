"use client"

import { Suspense } from "react"
import Link from "next/link"
import { Loader2, RefreshCw } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Can } from "@/components/common/can"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { DataTable } from "@/components/data-table/data-table"
import { stockReports, useGenerateReport } from "@/features/inventory/stock-levels"
import { useListParams } from "@/hooks/use-list-params"
import { date, dateTime, num } from "@/lib/format"
import { PERMISSIONS } from "@/lib/permissions"

function Reports() {
  const { params, setParams } = useListParams({ sort: "-date" })
  const list = stockReports.useList(params)
  const gen = useGenerateReport()
  return (
    <>
      <PageHeader
        title="Daily reorder reports"
        description="Built every morning at 7:00 (Nepal time): every product below its low-stock threshold, with units pending in orders and a suggested reorder quantity. Inventory staff are notified by email and in the app."
        actions={<Can permission={PERMISSIONS.inventoryWrite}><Button disabled={gen.isPending} onClick={() => gen.mutate(undefined)}>{gen.isPending ? <Loader2 className="animate-spin" /> : <RefreshCw />} Generate today&apos;s report</Button></Can>}
      />
      <DataTable
        query={list}
        params={params}
        setParams={setParams}
        rowHref={(r) => `/inventory/reports/${r.id}`}
        columns={[
          { key: "d", header: "Date", cell: (r) => <Link href={`/inventory/reports/${r.id}`} className="font-medium hover:underline">{date(r.date)}</Link> },
          { key: "o", header: "Out of stock", align: "right", cell: (r) => (r.counts.out ? <StatusBadge tone="danger" label={num(r.counts.out)} /> : <span className="text-muted-foreground">0</span>) },
          { key: "l", header: "Low", align: "right", cell: (r) => (r.counts.low ? <StatusBadge tone="warning" label={num(r.counts.low)} /> : <span className="text-muted-foreground">0</span>) },
          { key: "p", header: "Pending in orders", align: "right", hideOnMobile: true, cell: (r) => <span className="tabular-nums">{num(r.counts.pendingUnits)}</span> },
          { key: "s", header: "Suggested reorder", align: "right", cell: (r) => <b className="tabular-nums">{num(r.counts.suggestedUnits)}</b> },
          { key: "g", header: "Generated", hideOnMobile: true, cell: (r) => <span className="text-xs text-muted-foreground">{dateTime(r.generatedAt)} · {r.trigger === "manual" ? `by ${r.generatedBy?.name ?? "staff"}` : "automatic"}</span> },
        ]}
        empty={{ title: "No reports yet", description: "The first report is built tomorrow at 7:00, or generate one now." }}
      />
    </>
  )
}

export default function StockReportsPage() {
  return <Suspense><Reports /></Suspense>
}
