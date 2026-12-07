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
import { refunds } from "@/features/finance/api"
import { useListParams } from "@/hooks/use-list-params"
import { date, money } from "@/lib/format"
import { PERMISSIONS } from "@/lib/permissions"

function Refunds() {
  const { params, setParams } = useListParams({ sort: "-createdAt" })
  const list = refunds.useList(params)
  const approve = refunds.useAction("approve", { success: "Refund approved and sent for processing", invalidate: ["invoices", "payments"] })
  const reject = refunds.useAction<{ reason: string }>("reject", { success: "Refund rejected" })
  return (
    <>
      <PageHeader title="Refunds" description="Track refunds from cancellations and returns. Gateway refunds are processed automatically once approved." />
      <DataToolbar params={params} setParams={setParams} searchPlaceholder="Search reference, order or buyer…" filters={[{ key: "status", label: "Status", options: opts(["requested", "processing", "completed", "rejected"]) }]} />
      <DataTable
        query={list}
        params={params}
        setParams={setParams}
        columns={[
          { key: "r", header: "Reference", cell: (r) => <span className="font-mono text-sm">{r.reference}</span> },
          { key: "o", header: "Order", cell: (r) => <Link href={`/orders/${r.order.id}`} className="hover:underline">{r.order.number}</Link> },
          { key: "b", header: "Buyer", hideOnMobile: true, cell: (r) => r.buyer.name },
          { key: "re", header: "Reason", hideOnMobile: true, cell: (r) => <span className="line-clamp-1 max-w-64">{r.reason}</span> },
          { key: "d", header: "Requested", hideOnMobile: true, cell: (r) => date(r.createdAt) },
          { key: "a", header: "Amount", align: "right", cell: (r) => money(r.amount) },
          { key: "s", header: "Status", cell: (r) => <StatusBadge status={r.status} /> },
          {
            key: "x", header: <span className="sr-only">Actions</span>, align: "right",
            cell: (r) => r.status === "requested" && (
              <Can permission={PERMISSIONS.financeWrite}>
                <div className="flex justify-end gap-1">
                  <ConfirmDialog title="Reject refund?" destructive confirmLabel="Reject" reasonLabel="Reason" onConfirm={(reason) => reject.mutateAsync({ id: r.id, body: { reason: reason! } })} trigger={<Button size="sm" variant="ghost">Reject</Button>} />
                  <ConfirmDialog title={`Approve refund of ${money(r.amount)}?`} confirmLabel="Approve" onConfirm={() => approve.mutateAsync({ id: r.id })} trigger={<Button size="sm">Approve</Button>} />
                </div>
              </Can>
            ),
          },
        ]}
        empty={{ title: "No refunds" }}
      />
    </>
  )
}

export default function RefundsPage() {
  return <Suspense><Refunds /></Suspense>
}
