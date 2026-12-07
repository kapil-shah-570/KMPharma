"use client"

import { Suspense } from "react"
import Link from "next/link"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { DataTable } from "@/components/data-table/data-table"
import { DataToolbar, opts } from "@/components/data-table/toolbar"
import { rfqs } from "@/features/rfqs/api"
import { useListParams } from "@/hooks/use-list-params"
import { ago, date, money, num } from "@/lib/format"
import { differenceInHours, parseISO } from "date-fns"

function Rfqs() {
  const { params, setParams } = useListParams({ sort: "-createdAt" })
  const list = rfqs.useList(params)
  return (
    <>
      <DataToolbar params={params} setParams={setParams} searchPlaceholder="Search RFQ, buyer or product…" filters={[
        { key: "status", label: "Status", options: opts(["open", "quoted", "negotiating", "accepted", "converted", "rejected", "expired"]) },
        { key: "buyerType", label: "Buyer type", options: opts(["pharmacy", "hospital", "clinic", "distributor", "wholesaler"]) },
      ]} />
      <DataTable
        query={list}
        params={params}
        setParams={setParams}
        rowHref={(r) => `/rfqs/${r.id}`}
        columns={[
          { key: "n", header: "RFQ", cell: (r) => <div className="min-w-48"><Link href={`/rfqs/${r.id}`} className="font-medium hover:underline">{r.title}</Link><p className="text-xs text-muted-foreground">{r.number} · {ago(r.createdAt)}</p></div> },
          { key: "b", header: "Buyer", cell: (r) => <div><p>{r.buyer.name}</p><p className="text-xs capitalize text-muted-foreground">{r.buyer.type}</p></div> },
          { key: "i", header: "Items", align: "right", hideOnMobile: true, cell: (r) => num(r.items.length) },
          { key: "req", header: "Required by", hideOnMobile: true, cell: (r) => date(r.requiredBy) },
          {
            key: "exp", header: "Closes", sort: "expiresAt",
            cell: (r) => {
              const h = differenceInHours(parseISO(r.expiresAt), new Date())
              return <span className={h < 0 ? "text-muted-foreground" : h < 48 ? "font-medium text-amber-700" : ""}>{h < 0 ? "Closed" : h < 48 ? `${h}h left` : date(r.expiresAt)}</span>
            },
          },
          { key: "q", header: "My quote", align: "right", hideOnMobile: true, cell: (r) => r.myQuotation ? <span className="tabular-nums">{money(r.myQuotation.total)} <span className="text-xs text-muted-foreground">v{r.myQuotation.version}</span></span> : "—" },
          { key: "s", header: "Status", cell: (r) => <StatusBadge status={r.status} /> },
        ]}
        empty={{ title: "No RFQs", description: "Requests for quotation from verified buyers will appear here." }}
      />
    </>
  )
}

export default function RfqsPage() {
  return (
    <>
      <PageHeader title="RFQs & quotations" description="Respond to buyer requests, negotiate and convert accepted quotations into orders." />
      <Suspense><Rfqs /></Suspense>
    </>
  )
}
