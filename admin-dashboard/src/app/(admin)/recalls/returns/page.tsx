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
import { DocumentViewer } from "@/components/admin/document-viewer"
import { returns } from "@/features/admin/orders"
import { useListParams } from "@/hooks/use-list-params"
import { dateTime, humanize, num } from "@/lib/format"
import { PERMISSIONS } from "@/lib/permissions"

function Returns() {
  const { params, setParams } = useListParams({ sort: "-createdAt" })
  const list = returns.useList(params)
  const toDispute = returns.useAction<{ reason: string }>("escalate", { success: "Escalated to a dispute" })
  const qualityReport = returns.useAction<{ reason: string }>("quality-report", { success: "Forwarded to compliance as a quality report" })
  return (
    <>
      <DataToolbar params={params} setParams={setParams} searchPlaceholder="Return, order, batch…" filters={[{ key: "type", label: "Type", options: opts(["return", "replacement", "damage_report"]) }, { key: "status", label: "Status", options: opts(["requested", "approved", "rejected", "received", "refunded", "replaced"]) }, { key: "overdue", label: "SLA", options: [{ value: "true", label: "Seller response overdue" }] }]} dateFilter={{}} />
      <DataTable query={list} params={params} setParams={setParams} columns={[
        { key: "n", header: "Request", cell: (r) => <div><p className="font-medium">{r.number}</p><p className="text-xs text-muted-foreground">{humanize(r.type)} · {dateTime(r.createdAt)}</p></div> },
        { key: "o", header: "Order", cell: (r) => <Link href={`/orders/${r.order.id}`} className="hover:underline">{r.order.number}</Link> },
        { key: "p", header: "Buyer → seller", hideOnMobile: true, cell: (r) => <span className="text-xs">{r.buyer.name} → {r.seller.name}</span> },
        { key: "i", header: "Items", cell: (r) => <div className="max-w-72 text-xs">{r.items.map((i, k) => <p key={k}>{i.productName} × {num(i.quantity)} — {i.reason}{i.batchNumber ? ` (${i.batchNumber})` : ""}</p>)}</div> },
        { key: "e", header: "Evidence", hideOnMobile: true, cell: (r) => <div className="flex flex-wrap gap-1">{r.attachments.slice(0, 2).map((a) => <DocumentViewer key={a.id} fileId={a.id} name={a.name} mimeType={a.mimeType} label="View" />)}</div> },
        { key: "s", header: "Status", cell: (r) => <StatusBadge status={r.status} /> },
        { key: "x", header: <span className="sr-only">Actions</span>, align: "right", cell: (r) => (
          <Can permission={PERMISSIONS.disputesResolve}>
            <div className="flex justify-end gap-1">
              {r.type === "damage_report" && <ConfirmDialog title="Raise quality report?" description="Sends to compliance for batch investigation (possible recall)." confirmLabel="Forward" reasonLabel="Notes" onConfirm={(x) => qualityReport.mutateAsync({ id: r.id, body: { reason: x! } })} trigger={<Button size="sm" variant="outline">Quality report</Button>} />}
              {["requested", "rejected"].includes(r.status) && <ConfirmDialog title="Escalate to dispute?" confirmLabel="Escalate" reasonLabel="Reason" onConfirm={(x) => toDispute.mutateAsync({ id: r.id, body: { reason: x! } })} trigger={<Button size="sm" variant="ghost">Escalate</Button>} />}
            </div>
          </Can>
        ) },
      ]} empty={{ title: "No returns or damage reports" }} />
    </>
  )
}

export default function AdminReturnsPage() { return <><PageHeader title="Returns & damaged product reports" /><Suspense><Returns /></Suspense></> }
