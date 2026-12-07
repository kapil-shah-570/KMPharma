"use client"

import { Suspense } from "react"
import Link from "next/link"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { ConfirmDialog } from "@/components/common/confirm-dialog"
import { Button } from "@/components/ui/button"
import { DataTable } from "@/components/data-table/data-table"
import { DataToolbar, opts } from "@/components/data-table/toolbar"
import { StarRating } from "@/components/shared/star-rating"
import { reviews } from "@/features/reviews/api"
import { useListParams } from "@/hooks/use-list-params"
import { date } from "@/lib/format"

function Reviews() {
  const { params, setParams } = useListParams({ sort: "-createdAt" })
  const list = reviews.useList(params)
  const flag = reviews.useAction<{ reason: string }>("flag-response", { success: "Reported to moderation" })
  return (
    <>
      <DataToolbar params={params} setParams={setParams} searchPlaceholder="Supplier or order…" filters={[{ key: "status", label: "Status", options: opts(["pending_moderation", "published", "rejected", "disputed"]) }]} />
      <DataTable query={list} params={params} setParams={setParams} columns={[
        { key: "s", header: "Supplier", cell: (r) => <div><p className="font-medium">{r.supplier.name}</p><p className="text-xs text-muted-foreground">Order <Link href={`/account/orders/${r.order.id}`} className="hover:underline">{r.order.number}</Link> · {date(r.createdAt)}</p></div> },
        { key: "r", header: "Rating", cell: (r) => <StarRating value={r.ratings.overall} label="Overall" size="sm" /> },
        { key: "c", header: "Feedback", hideOnMobile: true, cell: (r) => <div className="max-w-md text-sm"><p className="line-clamp-2">{r.comment ?? "—"}</p>{r.supplierResponse && <p className="mt-1 line-clamp-2 text-xs text-muted-foreground"><b>Supplier:</b> {r.supplierResponse}</p>}{r.moderationNote && <p className="mt-1 text-xs text-amber-700">Moderation: {r.moderationNote}</p>}</div> },
        { key: "st", header: "Status", cell: (r) => <StatusBadge status={r.status === "pending_moderation" ? "under_review" : r.status} label={r.status === "pending_moderation" ? "In moderation" : undefined} /> },
        { key: "a", header: <span className="sr-only">Actions</span>, align: "right", cell: (r) => r.supplierResponse && r.status === "published" && (
          <ConfirmDialog title="Report supplier response?" description="Use this if the response contains abusive content or private information." confirmLabel="Report" reasonLabel="What's wrong?" onConfirm={(reason) => flag.mutateAsync({ id: r.id, body: { reason: reason! } })} trigger={<Button variant="ghost" size="sm">Report response</Button>} />
        ) },
      ]} empty={{ title: "No reviews yet", description: "You can review a supplier after an order is delivered." }} />
    </>
  )
}

export default function ReviewsPage() {
  return <><PageHeader title="Supplier reviews" description="Verified commercial feedback on completed transactions. Reviews are moderated before publishing." /><Suspense><Reviews /></Suspense></>
}
