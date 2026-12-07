"use client"

import { safeHref } from "@/lib/safe-url"
import { Suspense } from "react"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { ConfirmDialog } from "@/components/common/confirm-dialog"
import { Can } from "@/components/common/can"
import { DataTable } from "@/components/data-table/data-table"
import { DataToolbar, opts } from "@/components/data-table/toolbar"
import { returns } from "@/features/orders/api"
import { useListParams } from "@/hooks/use-list-params"
import { dateTime, humanize, num } from "@/lib/format"
import { PERMISSIONS } from "@/lib/permissions"

function Returns() {
  const { params, setParams } = useListParams({ sort: "-createdAt" })
  const list = returns.useList(params)
  const inv = ["orders", "batches", "stock-movements", "refunds"]
  const approve = returns.useAction("approve", { success: "Return approved. Buyer has been notified.", invalidate: inv })
  const reject = returns.useAction<{ reason: string }>("reject", { success: "Return rejected", invalidate: inv })
  const receive = returns.useAction<{ restock: boolean; notes?: string }>("receive", { success: "Goods received. Returned stock is quarantined for inspection.", invalidate: inv })
  const refund = returns.useAction("refund", { success: "Refund initiated", invalidate: inv })
  const replace = returns.useAction("replace", { success: "Replacement order created", invalidate: inv })

  return (
    <>
      <PageHeader title="Returns & replacements" description="Returned goods are quarantined automatically and never re-enter sellable stock without QC release." />
      <DataToolbar params={params} setParams={setParams} searchPlaceholder="Search return or order number…" filters={[
        { key: "type", label: "Type", options: opts(["return", "replacement"]) },
        { key: "status", label: "Status", options: opts(["requested", "approved", "rejected", "received", "refunded", "replaced"]) },
      ]} />
      <DataTable
        query={list}
        params={params}
        setParams={setParams}
        columns={[
          { key: "n", header: "Request", cell: (r) => <div><p className="font-medium">{r.number}</p><p className="text-xs text-muted-foreground">{dateTime(r.createdAt)}</p></div> },
          { key: "o", header: "Order", cell: (r) => <Link href={`/orders/${r.order.id}`} className="hover:underline">{r.order.number}</Link> },
          { key: "b", header: "Buyer", hideOnMobile: true, cell: (r) => r.buyer.name },
          { key: "t", header: "Type", cell: (r) => humanize(r.type) },
          { key: "i", header: "Items", hideOnMobile: true, cell: (r) => <div className="max-w-72 text-xs">{r.items.map((i) => <p key={i.orderItemId}>{i.productName} × {num(i.quantity)} — <span className="text-muted-foreground">{i.reason}</span></p>)}</div> },
          { key: "att", header: "Evidence", hideOnMobile: true, cell: (r) => r.attachments.length ? r.attachments.map((a) => <a key={a.id} href={safeHref(a.url) ?? "#"} target="_blank" rel="noreferrer" className="block text-xs text-primary hover:underline">{a.name}</a>) : "—" },
          { key: "s", header: "Status", cell: (r) => <StatusBadge status={r.status} /> },
          {
            key: "a", header: <span className="sr-only">Actions</span>, align: "right",
            cell: (r) => (
              <Can permission={PERMISSIONS.ordersWrite}>
                <div className="flex justify-end gap-1">
                  {r.status === "requested" && (
                    <>
                      <ConfirmDialog title="Reject request?" destructive confirmLabel="Reject" reasonLabel="Reason" onConfirm={(reason) => reject.mutateAsync({ id: r.id, body: { reason: reason! } })} trigger={<Button size="sm" variant="ghost">Reject</Button>} />
                      <Button size="sm" onClick={() => approve.mutate({ id: r.id })}>Approve</Button>
                    </>
                  )}
                  {r.status === "approved" && (
                    <ConfirmDialog title="Mark goods received?" description="Items are added to quarantine stock for inspection." confirmLabel="Received" reasonLabel="Inspection notes" reasonRequired={false}
                      onConfirm={(notes) => receive.mutateAsync({ id: r.id, body: { restock: false, notes } })} trigger={<Button size="sm">Mark received</Button>} />
                  )}
                  {r.status === "received" && r.type === "return" && <Button size="sm" onClick={() => refund.mutate({ id: r.id })}>Issue refund</Button>}
                  {r.status === "received" && r.type === "replacement" && <Button size="sm" onClick={() => replace.mutate({ id: r.id })}>Send replacement</Button>}
                </div>
              </Can>
            ),
          },
        ]}
        empty={{ title: "No return requests" }}
      />
    </>
  )
}

export default function ReturnsPage() {
  return <Suspense><Returns /></Suspense>
}
