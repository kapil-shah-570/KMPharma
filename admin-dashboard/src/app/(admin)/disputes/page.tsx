"use client"

import { Suspense } from "react"
import Link from "next/link"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { DataTable } from "@/components/data-table/data-table"
import { DataToolbar, opts } from "@/components/data-table/toolbar"
import { disputes } from "@/features/admin/orders"
import { useListParams } from "@/hooks/use-list-params"
import { ago, humanize, money } from "@/lib/format"
import { differenceInHours, parseISO } from "date-fns"

function Disputes() {
  const { params, setParams } = useListParams({ sort: "slaDueAt" })
  const list = disputes.useList(params)
  return (
    <>
      <DataToolbar params={params} setParams={setParams} searchPlaceholder="Dispute, order, buyer, seller…" filters={[
        { key: "category", label: "Type", options: opts(["buyer_complaint", "seller_complaint", "payment", "delivery", "product_discrepancy", "return"]) },
        { key: "status", label: "Status", options: opts(["open", "under_review", "awaiting_party", "escalated", "resolved", "closed"]) },
        { key: "assignee", label: "Assignee", options: [{ value: "me", label: "Assigned to me" }, { value: "unassigned", label: "Unassigned" }] },
      ]} />
      <DataTable query={list} params={params} setParams={setParams} rowHref={(d) => `/disputes/${d.id}`} columns={[
        { key: "s", header: "Dispute", cell: (d) => <div className="max-w-72"><Link href={`/disputes/${d.id}`} className="font-medium hover:underline">{d.subject}</Link><p className="text-xs text-muted-foreground">{d.number} · {humanize(d.category)} · raised by {d.raisedBy}</p></div> },
        { key: "p", header: "Parties", hideOnMobile: true, cell: (d) => <span className="text-xs">{d.buyer.name} ↔ {d.seller.name}</span> },
        { key: "a", header: "Amount", align: "right", hideOnMobile: true, cell: (d) => money(d.amount) },
        { key: "e", header: "Level", cell: (d) => (d.escalationLevel ? <StatusBadge tone="danger" label={`L${d.escalationLevel}`} /> : "—") },
        { key: "as", header: "Assignee", hideOnMobile: true, cell: (d) => d.assignee?.name ?? <span className="text-muted-foreground">Unassigned</span> },
        { key: "sla", header: "SLA", cell: (d) => { if (!d.slaDueAt || ["resolved", "closed"].includes(d.status)) return "—"; const h = differenceInHours(parseISO(d.slaDueAt), new Date()); return <span className={h < 0 ? "font-medium text-destructive" : h < 24 ? "text-amber-700" : ""}>{h < 0 ? `${-h}h overdue` : `${h}h left`}</span> } },
        { key: "c", header: "Opened", hideOnMobile: true, cell: (d) => ago(d.createdAt) },
        { key: "st", header: "Status", cell: (d) => <StatusBadge status={d.status} /> },
      ]} empty={{ title: "No disputes" }} />
    </>
  )
}

export default function DisputesPage() { return <><PageHeader title="Disputes" description="Buyer and seller complaints, payment, delivery, discrepancy and return disputes." /><Suspense><Disputes /></Suspense></> }
