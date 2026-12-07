"use client"

import { Suspense } from "react"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { PageHeader } from "@/components/common/page-header"
import { ConfirmDialog } from "@/components/common/confirm-dialog"
import { Can } from "@/components/common/can"
import { DataTable } from "@/components/data-table/data-table"
import { DataToolbar } from "@/components/data-table/toolbar"
import { ExportButton } from "@/components/data-table/export-button"
import { balances } from "@/features/admin/finance"
import { useListParams } from "@/hooks/use-list-params"
import { date, money } from "@/lib/format"
import { PERMISSIONS } from "@/lib/permissions"

function Balances() {
  const { params, setParams } = useListParams({ sort: "-available" })
  const list = balances.useList(params)
  const hold = balances.useAction<{ reason: string }>("hold", { success: "Payouts held for this seller" })
  const release = balances.useAction<{ reason: string }>("release", { success: "Payout hold released" })
  return (
    <>
      <DataToolbar params={params} setParams={setParams} searchPlaceholder="Seller…" filters={[{ key: "hasHold", label: "Holds", options: [{ value: "true", label: "Has funds on hold" }] }]}>
        <ExportButton onExport={(f) => balances.exportFile(params, f)} />
      </DataToolbar>
      <DataTable query={list} params={params} setParams={setParams} columns={[
        { key: "s", header: "Seller", cell: (b) => <Link href={`/companies/${b.seller.id}`} className="font-medium hover:underline">{b.seller.name}</Link> },
        { key: "a", header: "Available", align: "right", sort: "available", cell: (b) => <b className="tabular-nums">{money(b.available)}</b> },
        { key: "p", header: "Pending (in hold period)", align: "right", hideOnMobile: true, cell: (b) => money(b.pending) },
        { key: "h", header: "On hold", align: "right", cell: (b) => <span className={b.onHold > 0 ? "text-amber-700" : ""}>{money(b.onHold)}</span> },
        { key: "g", header: "Lifetime gross", align: "right", hideOnMobile: true, cell: (b) => money(b.lifetimeGross) },
        { key: "c", header: "Lifetime commission", align: "right", hideOnMobile: true, cell: (b) => money(b.lifetimeCommission) },
        { key: "l", header: "Last payout", hideOnMobile: true, cell: (b) => date(b.lastPayoutAt) },
        { key: "x", header: <span className="sr-only">Actions</span>, align: "right", cell: (b) => (
          <Can permission={PERMISSIONS.settlementsApprove}>
            {b.onHold > 0 ? <ConfirmDialog title="Release payout hold?" confirmLabel="Release" reasonLabel="Reason" onConfirm={(r) => release.mutateAsync({ id: b.id, body: { reason: r! } })} trigger={<Button size="sm" variant="outline">Release hold</Button>} />
              : <ConfirmDialog title="Hold payouts?" description="Available funds are withheld from settlements until released." destructive confirmLabel="Hold" reasonLabel="Reason" onConfirm={(r) => hold.mutateAsync({ id: b.id, body: { reason: r! } })} trigger={<Button size="sm" variant="ghost">Hold payouts</Button>} />}
          </Can>
        ) },
      ]} empty={{ title: "No seller balances" }} />
    </>
  )
}

export default function BalancesPage() { return <><PageHeader title="Seller balances" /><Suspense><Balances /></Suspense></> }
