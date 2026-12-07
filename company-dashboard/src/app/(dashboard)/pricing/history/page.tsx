"use client"

import { Suspense } from "react"
import Link from "next/link"
import { ArrowRight } from "lucide-react"
import { PageHeader } from "@/components/common/page-header"
import { DataTable } from "@/components/data-table/data-table"
import { DataToolbar } from "@/components/data-table/toolbar"
import { ExportButton } from "@/components/data-table/export-button"
import { priceHistory } from "@/features/pricing/api"
import { useListParams } from "@/hooks/use-list-params"
import { date, dateTime, money } from "@/lib/format"
import { cn } from "@/lib/utils"

function HistoryTable() {
  const { params, setParams } = useListParams({ sort: "-createdAt" })
  const list = priceHistory.useList(params)
  return (
    <>
      <DataToolbar params={params} setParams={setParams} searchPlaceholder="Search product…" dateFilter={{ label: "Changed" }}>
        <ExportButton onExport={(f) => priceHistory.exportFile(params, f)} />
      </DataToolbar>
      <DataTable
        query={list}
        params={params}
        setParams={setParams}
        columns={[
          { key: "when", header: "Changed", sort: "createdAt", cell: (h) => dateTime(h.createdAt) },
          { key: "product", header: "Product", cell: (h) => <Link href={`/products/${h.product.id}`} className="font-medium hover:underline">{h.product.name}</Link> },
          {
            key: "change", header: "Change",
            cell: (h) => (
              <span className="inline-flex items-center gap-1.5 tabular-nums">
                {money(h.previousPrice)} <ArrowRight className="size-3 text-muted-foreground" />
                <b className={cn(h.newPrice > h.previousPrice ? "text-red-600" : "text-emerald-600")}>{money(h.newPrice)}</b>
              </span>
            ),
          },
          { key: "eff", header: "Effective", cell: (h) => date(h.effectiveFrom) },
          { key: "by", header: "By", hideOnMobile: true, cell: (h) => h.changedBy.name },
          { key: "reason", header: "Reason", hideOnMobile: true, cell: (h) => h.reason ?? "—" },
        ]}
        empty={{ title: "No price changes yet" }}
      />
    </>
  )
}

export default function PriceHistoryPage() {
  return (
    <>
      <PageHeader title="Price history" description="Immutable audit trail of every price change." />
      <Suspense><HistoryTable /></Suspense>
    </>
  )
}
