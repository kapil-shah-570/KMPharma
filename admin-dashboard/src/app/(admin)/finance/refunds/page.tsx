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
import { ExportButton } from "@/components/data-table/export-button"
import { refunds } from "@/features/admin/finance"
import { useListParams } from "@/hooks/use-list-params"
import { dateTime, money } from "@/lib/format"
import { PERMISSIONS } from "@/lib/permissions"

function Refunds() {
  const { params, setParams } = useListParams({ sort: "-createdAt" })
  const list = refunds.useList(params)
  const approve = refunds.useAction<{ reason: string }>("approve", { success: "Refund approved and queued with the gateway", invalidate: ["finance-txns"] })
  const reject = refunds.useAction<{ reason: string }>("reject", { success: "Refund rejected" })
  const retry = refunds.useAction("retry", { success: "Refund retried" })
  return (
    <>
      <DataToolbar params={params} setParams={setParams} searchPlaceholder="Reference, order, buyer, seller…" filters={[{ key: "status", label: "Status", options: opts(["requested", "approved", "processing", "completed", "rejected", "failed"]) }]} dateFilter={{}}>
        <ExportButton onExport={(f) => refunds.exportFile(params, f)} />
      </DataToolbar>
      <DataTable query={list} params={params} setParams={setParams} columns={[
        { key: "r", header: "Refund", cell: (r) => <div><p className="font-mono text-sm">{r.reference}</p><p className="text-xs text-muted-foreground">{dateTime(r.createdAt)}</p></div> },
        { key: "o", header: "Order", cell: (r) => <Link href={`/orders/${r.order.id}`} className="hover:underline">{r.order.number}</Link> },
        { key: "p", header: "Buyer / seller", hideOnMobile: true, cell: (r) => <span className="text-xs">{r.buyer.name} / {r.seller.name}</span> },
        { key: "re", header: "Reason", hideOnMobile: true, cell: (r) => <span className="line-clamp-1 max-w-56 text-sm">{r.reason}</span> },
        { key: "a", header: "Amount", align: "right", cell: (r) => <b className="tabular-nums">{money(r.amount)}</b> },
        { key: "s", header: "Status", cell: (r) => <StatusBadge status={r.status} /> },
        { key: "x", header: <span className="sr-only">Actions</span>, align: "right", cell: (r) => (
          <Can permission={PERMISSIONS.financeManage}>
            <div className="flex justify-end gap-1">
              {r.status === "requested" && <>
                <ConfirmDialog title="Reject refund?" destructive confirmLabel="Reject" reasonLabel="Reason" onConfirm={(x) => reject.mutateAsync({ id: r.id, body: { reason: x! } })} trigger={<Button size="sm" variant="ghost">Reject</Button>} />
                <ConfirmDialog title={`Approve refund of ${money(r.amount)}?`} description="Funds are returned via the original payment method; the seller balance is debited." confirmLabel="Approve" reasonLabel="Approval note" onConfirm={(x) => approve.mutateAsync({ id: r.id, body: { reason: x! } })} trigger={<Button size="sm">Approve</Button>} />
              </>}
              {r.status === "failed" && <Button size="sm" variant="outline" onClick={() => retry.mutate({ id: r.id })}>Retry</Button>}
            </div>
          </Can>
        ) },
      ]} empty={{ title: "No refunds" }} />
    </>
  )
}

export default function RefundsPage() { return <><PageHeader title="Refunds" /><Suspense><Refunds /></Suspense></> }
