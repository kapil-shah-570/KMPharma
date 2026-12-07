"use client"

import { Suspense } from "react"
import Link from "next/link"
import { Snowflake } from "lucide-react"
import { Button } from "@/components/ui/button"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { ConfirmDialog } from "@/components/common/confirm-dialog"
import { Can } from "@/components/common/can"
import { DataTable } from "@/components/data-table/data-table"
import { DataToolbar, opts } from "@/components/data-table/toolbar"
import { warehouses } from "@/features/admin/logistics"
import { useListParams } from "@/hooks/use-list-params"
import { date } from "@/lib/format"
import { PERMISSIONS } from "@/lib/permissions"

function Warehouses() {
  const { params, setParams } = useListParams({ sort: "company" })
  const list = warehouses.useList(params)
  const verifyCold = warehouses.useAction<{ reason: string }>("verify-cold-chain", { success: "Cold storage verified" })
  const suspend = warehouses.useAction<{ reason: string }>("suspend", { success: "Warehouse suspended; its stock is no longer allocatable" })
  return (
    <>
      <DataToolbar params={params} setParams={setParams} searchPlaceholder="Warehouse, code or company…" filters={[{ key: "coldChain", label: "Cold storage", options: [{ value: "true", label: "Cold storage" }, { value: "unverified", label: "Cold storage unverified" }] }, { key: "status", label: "Status", options: opts(["active", "inactive", "suspended"]) }]} />
      <DataTable query={list} params={params} setParams={setParams} columns={[
        { key: "n", header: "Warehouse", cell: (w) => <div><p className="inline-flex items-center gap-1 font-medium">{w.name}{w.coldChain && <Snowflake className="size-3.5 text-brand-600" />}</p><p className="font-mono text-xs text-muted-foreground">{w.code} · {w.city}</p></div> },
        { key: "c", header: "Company", cell: (w) => <Link href={`/companies/${w.company.id}`} className="hover:underline">{w.company.name}</Link> },
        { key: "cc", header: "Cold storage", cell: (w) => (!w.coldChain ? "—" : w.coldChainVerified ? <StatusBadge tone="success" label="Verified" /> : <StatusBadge tone="warning" label="Unverified" />) },
        { key: "i", header: "Last inspection", hideOnMobile: true, cell: (w) => date(w.lastInspectionAt) },
        { key: "s", header: "Status", cell: (w) => <StatusBadge status={w.status} /> },
        { key: "x", header: <span className="sr-only">Actions</span>, align: "right", cell: (w) => (
          <Can permission={PERMISSIONS.logisticsManage}>
            <div className="flex justify-end gap-1">
              {w.coldChain && !w.coldChainVerified && <ConfirmDialog title="Verify cold storage?" description="Confirm temperature mapping / calibration certificates and monitoring." confirmLabel="Verify" reasonLabel="Evidence reference" onConfirm={(r) => verifyCold.mutateAsync({ id: w.id, body: { reason: r! } })} trigger={<Button size="sm" variant="outline">Verify cold storage</Button>} />}
              {w.status === "active" && <ConfirmDialog title="Suspend warehouse?" destructive confirmLabel="Suspend" reasonLabel="Reason" onConfirm={(r) => suspend.mutateAsync({ id: w.id, body: { reason: r! } })} trigger={<Button size="sm" variant="ghost">Suspend</Button>} />}
            </div>
          </Can>
        ) },
      ]} empty={{ title: "No warehouses" }} />
    </>
  )
}

export default function WarehousesPage() { return <><PageHeader title="Seller warehouses" description="Storage locations registered by sellers." /><Suspense><Warehouses /></Suspense></> }
