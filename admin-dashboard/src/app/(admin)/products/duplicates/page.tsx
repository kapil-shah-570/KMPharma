"use client"

import { Suspense } from "react"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { ConfirmDialog } from "@/components/common/confirm-dialog"
import { Can } from "@/components/common/can"
import { EmptyState, ErrorState, PageSkeleton } from "@/components/common/states"
import { DataToolbar } from "@/components/data-table/toolbar"
import { duplicateClusters } from "@/features/admin/catalog"
import { useListParams } from "@/hooks/use-list-params"
import { PERMISSIONS } from "@/lib/permissions"

function Clusters() {
  const { params, setParams } = useListParams({ status: "open", sort: "-score" })
  const list = duplicateClusters.useList(params)
  const dismiss = duplicateClusters.useAction<{ reason: string }>("dismiss", { success: "Marked as not duplicates" })
  const flag = duplicateClusters.useAction<{ keepProductId: string; reason: string }>("resolve", { success: "Duplicates suspended; sellers asked to consolidate", invalidate: ["products"] })
  return (
    <>
      <DataToolbar params={params} setParams={setParams} searchPlaceholder="Generic or brand…" filters={[{ key: "status", label: "Status", options: [{ value: "open", label: "Open" }, { value: "dismissed", label: "Dismissed" }, { value: "merged", label: "Resolved" }] }]} />
      {list.isLoading ? <PageSkeleton rows={3} /> : list.error ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !list.data?.items.length ? <EmptyState title="No duplicate clusters" /> : (
        <div className="space-y-4">
          {list.data.items.map((c) => (
            <Card key={c.id} className="gap-3 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2"><p className="font-medium">{c.key} <span className="text-sm font-normal text-muted-foreground">· {Math.round(c.score * 100)}% similarity</span></p><StatusBadge status={c.status} /></div>
              <ul className="divide-y rounded-md border text-sm">
                {c.products.map((p) => (
                  <li key={p.id} className="flex flex-wrap items-center gap-3 px-3 py-2">
                    <Link href={`/products/${p.id}`} className="flex-1 font-medium hover:underline">{p.name} <span className="font-normal text-muted-foreground">· {p.company.name} · GTIN {p.gtin ?? "—"} · Reg {p.registrationNumber ?? "—"}</span></Link>
                    <StatusBadge status={p.status} />
                    {c.status === "open" && <Can permission={PERMISSIONS.productsModerate}><ConfirmDialog title="Keep this listing?" description="Other listings in this cluster from the same company are suspended. Different companies selling the same registered product are not duplicates." confirmLabel="Keep & resolve" reasonLabel="Reason" onConfirm={(r) => flag.mutateAsync({ id: c.id, body: { keepProductId: p.id, reason: r! } })} trigger={<Button size="sm" variant="outline">Keep this</Button>} /></Can>}
                  </li>
                ))}
              </ul>
              {c.status === "open" && <Can permission={PERMISSIONS.productsModerate}><ConfirmDialog title="Not duplicates?" confirmLabel="Dismiss" reasonLabel="Why are these distinct?" onConfirm={(r) => dismiss.mutateAsync({ id: c.id, body: { reason: r! } })} trigger={<Button size="sm" variant="ghost" className="self-start">Not duplicates</Button>} /></Can>}
            </Card>
          ))}
        </div>
      )}
    </>
  )
}

export default function DuplicatesPage() { return <><PageHeader title="Duplicate detection" description="Listings with matching generic, strength, form, pack, GTIN or registration number." /><Suspense><Clusters /></Suspense></> }
