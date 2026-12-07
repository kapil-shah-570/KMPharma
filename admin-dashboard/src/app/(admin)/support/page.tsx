"use client"

import { Suspense } from "react"
import Link from "next/link"
import { differenceInHours, parseISO } from "date-fns"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { DataTable } from "@/components/data-table/data-table"
import { DataToolbar, opts } from "@/components/data-table/toolbar"
import { tickets } from "@/features/admin/growth"
import { useListParams } from "@/hooks/use-list-params"
import { ago, humanize } from "@/lib/format"

function Tickets() {
  const { params, setParams } = useListParams({ sort: "slaDueAt" })
  const list = tickets.useList(params)
  return (
    <>
      <DataToolbar params={params} setParams={setParams} searchPlaceholder="Ticket, subject, organization…" filters={[
        { key: "side", label: "From", options: [{ value: "buyer", label: "Buyers" }, { value: "seller", label: "Sellers" }] },
        { key: "status", label: "Status", options: opts(["open", "in_progress", "awaiting_reply", "resolved", "closed"]) },
        { key: "priority", label: "Priority", options: opts(["low", "medium", "high", "urgent"]) },
        { key: "category", label: "Category", options: opts(["account", "orders", "payments", "products", "technical", "compliance", "other"]) },
        { key: "assignee", label: "Assignee", options: [{ value: "me", label: "Mine" }, { value: "unassigned", label: "Unassigned" }] },
      ]} />
      <DataTable query={list} params={params} setParams={setParams} rowHref={(t) => `/support/${t.id}`} columns={[
        { key: "s", header: "Ticket", cell: (t) => <div className="max-w-80"><Link href={`/support/${t.id}`} className="font-medium hover:underline">{t.subject}</Link><p className="text-xs text-muted-foreground">{t.number} · {humanize(t.category)}</p></div> },
        { key: "r", header: "Requester", cell: (t) => <div className="text-sm">{t.requester.orgName}<p className="text-xs text-muted-foreground">{t.requester.name} · {t.requester.side}</p></div> },
        { key: "p", header: "Priority", cell: (t) => <StatusBadge tone={t.priority === "urgent" ? "danger" : t.priority === "high" ? "warning" : "neutral"} label={humanize(t.priority)} /> },
        { key: "a", header: "Assignee", hideOnMobile: true, cell: (t) => t.assignee?.name ?? <span className="text-muted-foreground">—</span> },
        { key: "sla", header: "SLA", cell: (t) => { if (!t.slaDueAt || ["resolved", "closed"].includes(t.status)) return "—"; const h = differenceInHours(parseISO(t.slaDueAt), new Date()); return <span className={h < 0 ? "font-medium text-destructive" : h < 4 ? "text-amber-700" : ""}>{h < 0 ? `${-h}h overdue` : `${h}h`}</span> } },
        { key: "o", header: "Opened", hideOnMobile: true, cell: (t) => ago(t.createdAt) },
        { key: "st", header: "Status", cell: (t) => <StatusBadge status={t.status} /> },
      ]} empty={{ title: "No tickets" }} />
    </>
  )
}

export default function SupportPage() { return <><PageHeader title="Support tickets" description="Buyer and seller support." /><Suspense><Tickets /></Suspense></> }
