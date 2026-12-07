"use client"

import { Suspense } from "react"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { ConfirmDialog } from "@/components/common/confirm-dialog"
import { Can } from "@/components/common/can"
import { Button } from "@/components/ui/button"
import { DataTable } from "@/components/data-table/data-table"
import { DataToolbar, opts } from "@/components/data-table/toolbar"
import { transfers } from "@/features/inventory/api"
import { TransferDialog } from "@/features/inventory/transfer-dialog"
import { useListParams } from "@/hooks/use-list-params"
import { dateTime, num } from "@/lib/format"
import { PERMISSIONS } from "@/lib/permissions"

function Transfers() {
  const { params, setParams } = useListParams({ sort: "-createdAt" })
  const list = transfers.useList(params)
  const inv = ["batches", "stock-movements"]
  const dispatch = transfers.useAction("dispatch", { success: "Transfer dispatched", invalidate: inv })
  const receive = transfers.useAction("receive", { success: "Transfer received", invalidate: inv })
  const cancel = transfers.useAction<{ reason?: string }>("cancel", { success: "Transfer cancelled", invalidate: inv })

  return (
    <>
      <PageHeader title="Stock transfers" description="Move batches between warehouses. Stock is unavailable while in transit." actions={<Can permission={PERMISSIONS.inventoryWrite}><TransferDialog /></Can>} />
      <DataToolbar params={params} setParams={setParams} searchPlaceholder="Search transfer number…" filters={[{ key: "status", label: "Status", options: opts(["draft", "in_transit", "received", "cancelled"]) }]} />
      <DataTable
        query={list}
        params={params}
        setParams={setParams}
        columns={[
          { key: "n", header: "Transfer", cell: (t) => <span className="font-medium">{t.number}</span> },
          { key: "route", header: "Route", cell: (t) => `${t.fromWarehouse.name} → ${t.toWarehouse.name}` },
          { key: "items", header: "Items", hideOnMobile: true, cell: (t) => <div className="text-xs">{t.items.map((i) => <p key={i.batchId}>{i.productName} · <span className="font-mono">{i.batchNumber}</span> × {num(i.quantity)}</p>)}</div> },
          { key: "d", header: "Created", hideOnMobile: true, cell: (t) => dateTime(t.createdAt) },
          { key: "s", header: "Status", cell: (t) => <StatusBadge status={t.status} /> },
          {
            key: "a", header: <span className="sr-only">Actions</span>, align: "right",
            cell: (t) => (
              <Can permission={PERMISSIONS.inventoryWrite}>
                <div className="flex justify-end gap-1">
                  {t.status === "draft" && <Button size="sm" variant="outline" onClick={() => dispatch.mutate({ id: t.id })}>Dispatch</Button>}
                  {t.status === "in_transit" && <Button size="sm" onClick={() => receive.mutate({ id: t.id })}>Mark received</Button>}
                  {(t.status === "draft" || t.status === "in_transit") && (
                    <ConfirmDialog title="Cancel transfer?" description="Stock returns to the source warehouse." destructive confirmLabel="Cancel transfer" reasonLabel="Reason"
                      onConfirm={(reason) => cancel.mutateAsync({ id: t.id, body: { reason } })}
                      trigger={<Button size="sm" variant="ghost">Cancel</Button>} />
                  )}
                </div>
              </Can>
            ),
          },
        ]}
        empty={{ title: "No transfers" }}
      />
    </>
  )
}

export default function TransfersPage() {
  return <Suspense><Transfers /></Suspense>
}
