"use client"

import { Suspense } from "react"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { ConfirmDialog } from "@/components/common/confirm-dialog"
import { Can } from "@/components/common/can"
import { DataTable } from "@/components/data-table/data-table"
import { DataToolbar, opts } from "@/components/data-table/toolbar"
import { suspicious } from "@/features/admin/compliance"
import { useListParams } from "@/hooks/use-list-params"
import { ago, humanize, money } from "@/lib/format"
import { PERMISSIONS } from "@/lib/permissions"

function Suspicious() {
  const { params, setParams } = useListParams({ status: "open", sort: "-createdAt" })
  const list = suspicious.useList(params)
  const take = suspicious.useAction("assign-to-me", { success: "Assigned to you" })
  const clear = suspicious.useAction<{ reason: string }>("clear", { success: "Cleared" })
  const escalate = suspicious.useAction<{ reason: string }>("escalate", { success: "Escalated; buyer placed under review" })
  const report = suspicious.useAction<{ reason: string }>("report", { success: "Recorded as reported to the regulator" })
  return (
    <>
      <DataToolbar params={params} setParams={setParams} searchPlaceholder="Order, buyer or seller…" filters={[
        { key: "status", label: "Status", options: opts(["open", "under_review", "cleared", "escalated", "reported"]) },
        { key: "severity", label: "Severity", options: opts(["low", "medium", "high"]) },
      ]} dateFilter={{}} />
      <DataTable query={list} params={params} setParams={setParams} columns={[
        { key: "r", header: "Signal", cell: (s) => <div className="max-w-72"><p className="font-medium">{s.rule.name}</p><p className="line-clamp-2 text-xs text-muted-foreground">{s.details}</p></div> },
        { key: "o", header: "Order", cell: (s) => <Link href={`/orders/${s.order.id}`} className="hover:underline">{s.order.number}</Link> },
        { key: "b", header: "Buyer → seller", hideOnMobile: true, cell: (s) => <div className="text-xs"><Link href={`/buyers/${s.buyer.id}`} className="hover:underline">{s.buyer.name}</Link><p className="text-muted-foreground">→ {s.seller.name}</p></div> },
        { key: "a", header: "Amount", align: "right", hideOnMobile: true, cell: (s) => money(s.amount) },
        { key: "sv", header: "Severity", cell: (s) => <StatusBadge tone={s.severity === "high" ? "danger" : s.severity === "medium" ? "warning" : "neutral"} label={humanize(s.severity)} /> },
        { key: "as", header: "Assignee", hideOnMobile: true, cell: (s) => s.assignee?.name ?? "—" },
        { key: "d", header: "Detected", hideOnMobile: true, cell: (s) => ago(s.createdAt) },
        { key: "st", header: "Status", cell: (s) => <StatusBadge status={s.status} /> },
        { key: "x", header: <span className="sr-only">Actions</span>, align: "right", cell: (s) => ["open", "under_review"].includes(s.status) && (
          <Can permission={PERMISSIONS.complianceManage}>
            <DropdownMenu>
              <DropdownMenuTrigger asChild><Button size="sm" variant="outline">Review</Button></DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {!s.assignee && <DropdownMenuItem onClick={() => take.mutate({ id: s.id })}>Assign to me</DropdownMenuItem>}
                <ConfirmDialog title="Clear signal?" description="Confirms the activity is legitimate. Your reasoning is recorded." confirmLabel="Clear" reasonLabel="Justification" onConfirm={(r) => clear.mutateAsync({ id: s.id, body: { reason: r! } })} trigger={<DropdownMenuItem onSelect={(e) => e.preventDefault()}>Clear as legitimate</DropdownMenuItem>} />
                <ConfirmDialog title="Escalate?" description="Places further controlled-product purchases by this buyer on hold pending investigation." destructive confirmLabel="Escalate" reasonLabel="Findings" onConfirm={(r) => escalate.mutateAsync({ id: s.id, body: { reason: r! } })} trigger={<DropdownMenuItem onSelect={(e) => e.preventDefault()}>Escalate</DropdownMenuItem>} />
                <ConfirmDialog title="Record regulatory report?" description="Record that this was reported to the drug regulator / authorities." destructive confirmLabel="Record report" reasonLabel="Report reference and summary" onConfirm={(r) => report.mutateAsync({ id: s.id, body: { reason: r! } })} trigger={<DropdownMenuItem variant="destructive" onSelect={(e) => e.preventDefault()}>Report to regulator</DropdownMenuItem>} />
              </DropdownMenuContent>
            </DropdownMenu>
          </Can>
        ) },
      ]} empty={{ title: "No suspicious transactions" }} />
    </>
  )
}

export default function SuspiciousPage() { return <><PageHeader title="Suspicious transactions" description="Signals raised by regulatory pattern rules, e.g. unusual controlled-substance volumes or diversion patterns." /><Suspense><Suspicious /></Suspense></> }
