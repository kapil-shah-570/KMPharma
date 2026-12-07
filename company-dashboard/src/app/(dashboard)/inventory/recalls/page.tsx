"use client"

import { Suspense } from "react"
import { Button } from "@/components/ui/button"
import { Progress } from "@/components/ui/progress"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { ConfirmDialog } from "@/components/common/confirm-dialog"
import { Can } from "@/components/common/can"
import { DataTable } from "@/components/data-table/data-table"
import { DataToolbar, opts } from "@/components/data-table/toolbar"
import { recalls } from "@/features/inventory/api"
import { RecallDialog } from "@/features/inventory/recall-dialog"
import { useListParams } from "@/hooks/use-list-params"
import { date, humanize, num } from "@/lib/format"
import { PERMISSIONS } from "@/lib/permissions"

function Recalls() {
  const { params, setParams } = useListParams({ sort: "-initiatedAt" })
  const list = recalls.useList(params)
  const complete = recalls.useAction<{ notes?: string }>("complete", { success: "Recall closed" })
  return (
    <>
      <PageHeader title="Recall management" description="Track recalled batches, affected orders and recovered quantities." actions={<Can permission={PERMISSIONS.inventoryWrite}><RecallDialog /></Can>} />
      <DataToolbar params={params} setParams={setParams} searchPlaceholder="Search recall, product or batch…" filters={[{ key: "status", label: "Status", options: opts(["initiated", "in_progress", "completed"]) }, { key: "severity", label: "Class", options: opts(["class_i", "class_ii", "class_iii"]) }]} />
      <DataTable
        query={list}
        params={params}
        setParams={setParams}
        columns={[
          { key: "n", header: "Recall", cell: (r) => <div><p className="font-medium">{r.number}</p><p className="text-xs text-muted-foreground">{date(r.initiatedAt)}</p></div> },
          { key: "p", header: "Product", cell: (r) => r.product.name },
          { key: "b", header: "Batches", cell: (r) => <span className="font-mono text-xs">{r.batchNumbers.join(", ")}</span> },
          { key: "sev", header: "Class", hideOnMobile: true, cell: (r) => humanize(r.severity).replace("Class i", "Class I") },
          { key: "o", header: "Affected orders", align: "right", hideOnMobile: true, cell: (r) => num(r.affectedOrders) },
          {
            key: "rec", header: "Recovered", cell: (r) => (
              <div className="min-w-32"><Progress value={r.totalQty ? (r.recoveredQty / r.totalQty) * 100 : 0} className="h-1.5" /><p className="mt-1 text-xs tabular-nums text-muted-foreground">{num(r.recoveredQty)} / {num(r.totalQty)}</p></div>
            ),
          },
          { key: "s", header: "Status", cell: (r) => <StatusBadge status={r.status} /> },
          {
            key: "a", header: <span className="sr-only">Actions</span>, align: "right",
            cell: (r) => r.status !== "completed" && (
              <Can permission={PERMISSIONS.inventoryWrite}>
                <ConfirmDialog title="Close recall?" description="Remaining unrecovered stock will be written off." confirmLabel="Close recall" reasonLabel="Closing notes" reasonRequired={false}
                  onConfirm={(notes) => complete.mutateAsync({ id: r.id, body: { notes } })}
                  trigger={<Button size="sm" variant="outline">Close</Button>} />
              </Can>
            ),
          },
        ]}
        empty={{ title: "No recalls", description: "Recalls you initiate will appear here." }}
      />
    </>
  )
}

export default function RecallsPage() {
  return <Suspense><Recalls /></Suspense>
}
