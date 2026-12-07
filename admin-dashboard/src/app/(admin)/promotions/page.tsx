"use client"

import { Suspense } from "react"
import Link from "next/link"
import { AlertTriangle } from "lucide-react"
import { Button } from "@/components/ui/button"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { ConfirmDialog } from "@/components/common/confirm-dialog"
import { Can } from "@/components/common/can"
import { DataTable } from "@/components/data-table/data-table"
import { DataToolbar, opts } from "@/components/data-table/toolbar"
import { sellerPromotions } from "@/features/admin/growth"
import { useListParams } from "@/hooks/use-list-params"
import { date, humanize, num } from "@/lib/format"
import { PERMISSIONS } from "@/lib/permissions"

function Promos() {
  const { params, setParams } = useListParams({ status: "pending_approval", sort: "createdAt" })
  const list = sellerPromotions.useList(params)
  const approve = sellerPromotions.useAction<{ notes?: string }>("approve", { success: "Promotion approved" })
  const reject = sellerPromotions.useAction<{ reason: string }>("reject", { success: "Promotion rejected" })
  const pause = sellerPromotions.useAction<{ reason: string }>("pause", { success: "Promotion paused" })
  return (
    <>
      <DataToolbar params={params} setParams={setParams} searchPlaceholder="Promotion or company…" filters={[{ key: "status", label: "Status", options: opts(["pending_approval", "scheduled", "active", "paused", "rejected", "expired"]) }, { key: "campaign", label: "Campaign", options: opts(["general", "festival", "seasonal", "new_product", "customer_specific", "contractual"]) }]} />
      <DataTable query={list} params={params} setParams={setParams} columns={[
        { key: "n", header: "Promotion", cell: (p) => <div><p className="font-medium">{p.name}</p><p className="text-xs text-muted-foreground">{humanize(p.type)}{p.value ? ` · ${p.value}` : ""} · {humanize(p.campaign)} · {num(p.productCount)} products</p></div> },
        { key: "c", header: "Company", cell: (p) => <Link href={`/companies/${p.company.id}`} className="hover:underline">{p.company.name}</Link> },
        { key: "d", header: "Validity", hideOnMobile: true, cell: (p) => `${date(p.startsAt)} – ${date(p.endsAt)}` },
        { key: "w", header: "Compliance checks", cell: (p) => p.complianceWarnings.length ? <ul className="space-y-0.5 text-xs text-amber-800">{p.complianceWarnings.map((w) => <li key={w} className="flex gap-1"><AlertTriangle className="mt-0.5 size-3 shrink-0" /> {w}</li>)}</ul> : <span className="text-xs text-emerald-700">No issues</span> },
        { key: "s", header: "Status", cell: (p) => <StatusBadge status={p.status} /> },
        { key: "x", header: <span className="sr-only">Actions</span>, align: "right", cell: (p) => (
          <Can permission={PERMISSIONS.promotionsManage}>
            <div className="flex justify-end gap-1">
              {p.status === "pending_approval" && <>
                <ConfirmDialog title="Reject promotion?" destructive confirmLabel="Reject" reasonLabel="Reason (shared with seller)" onConfirm={(r) => reject.mutateAsync({ id: p.id, body: { reason: r! } })} trigger={<Button size="sm" variant="ghost">Reject</Button>} />
                <ConfirmDialog title="Approve promotion?" description={p.complianceWarnings.length ? "This promotion has compliance warnings. Approval is blocked server-side for regulated-price breaches." : undefined} confirmLabel="Approve" reasonLabel="Notes" reasonRequired={false} onConfirm={(n) => approve.mutateAsync({ id: p.id, body: { notes: n } })} trigger={<Button size="sm">Approve</Button>} />
              </>}
              {p.status === "active" && <ConfirmDialog title="Pause promotion?" destructive confirmLabel="Pause" reasonLabel="Reason" onConfirm={(r) => pause.mutateAsync({ id: p.id, body: { reason: r! } })} trigger={<Button size="sm" variant="ghost">Pause</Button>} />}
            </div>
          </Can>
        ) },
      ]} empty={{ title: "No promotions awaiting approval" }} />
    </>
  )
}

export default function PromotionsPage() { return <><PageHeader title="Seller promotions" description="Approve discount schemes. Discounts cannot breach regulated pricing or promote restricted medicines." /><Suspense><Promos /></Suspense></> }
