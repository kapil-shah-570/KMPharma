"use client"

import { use } from "react"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { QueryBoundary } from "@/components/common/states"
import { PromotionForm } from "@/features/promotions/promotion-form"
import { promotions } from "@/features/promotions/api"
import { num } from "@/lib/format"

export default function PromotionDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const q = promotions.useOne(id)
  return (
    <QueryBoundary query={q}>
      {(p) => (
        <>
          <PageHeader
            title={<span className="flex items-center gap-2">{p.name} <StatusBadge status={p.status} /></span>}
            description={`Redeemed ${num(p.usedCount)} time(s)${p.usageLimit ? ` of ${num(p.usageLimit)}` : ""}`}
          />
          {p.status === "rejected" && p.rejectionReason && <p role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800"><b>Rejected:</b> {p.rejectionReason}</p>}
          <PromotionForm promotion={p} />
        </>
      )}
    </QueryBoundary>
  )
}
