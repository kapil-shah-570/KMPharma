"use client"

import { Suspense } from "react"
import Link from "next/link"
import { Check, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { PageHeader } from "@/components/common/page-header"
import { ConfirmDialog } from "@/components/common/confirm-dialog"
import { DataTable } from "@/components/data-table/data-table"
import { DataToolbar } from "@/components/data-table/toolbar"
import { purchaseOrders, usePOActions } from "@/features/purchase-orders/api"
import { useListParams } from "@/hooks/use-list-params"
import { ago, money } from "@/lib/format"

function Approvals() {
  const { params, setParams } = useListParams({ sort: "createdAt" })
  const list = purchaseOrders.useList({ ...params, pendingWithMe: true })
  const a = usePOActions()
  return (
    <>
      <PageHeader title="Awaiting my approval" description="Purchase orders routed to you by your organization's approval rules." />
      <DataToolbar params={params} setParams={setParams} searchPlaceholder="PO number or requester…" />
      <DataTable query={list} params={params} setParams={setParams} columns={[
        { key: "n", header: "PO", cell: (p) => <div><Link href={`/account/purchase-orders/${p.id}`} className="font-medium hover:underline">{p.number}</Link><p className="text-xs text-muted-foreground">{p.items.length} lines · {ago(p.createdAt)}</p></div> },
        { key: "r", header: "Requested by", cell: (p) => `${p.requestedBy.name} · ${p.branch.name}` },
        { key: "s", header: "Suppliers", hideOnMobile: true, cell: (p) => p.suppliers.map((s) => s.name).join(", ") },
        { key: "t", header: "Total", align: "right", cell: (p) => <b className="tabular-nums">{money(p.total, p.currency)}</b> },
        {
          key: "a", header: <span className="sr-only">Decide</span>, align: "right", cell: (p) => (
            <div className="flex justify-end gap-1">
              <ConfirmDialog title={`Reject ${p.number}?`} destructive confirmLabel="Reject" reasonLabel="Comment" onConfirm={(c) => a.reject.mutateAsync({ id: p.id, body: { comment: c! } })} trigger={<Button size="sm" variant="ghost"><X /> Reject</Button>} />
              <ConfirmDialog title={`Approve ${money(p.total, p.currency)}?`} confirmLabel="Approve" reasonLabel="Comment (optional)" reasonRequired={false} onConfirm={(c) => a.approve.mutateAsync({ id: p.id, body: { comment: c } })} trigger={<Button size="sm"><Check /> Approve</Button>} />
            </div>
          ),
        },
      ]} empty={{ title: "Nothing waiting for you", description: "You're all caught up." }} />
    </>
  )
}

export default function ApprovalsPage() { return <Suspense><Approvals /></Suspense> }
