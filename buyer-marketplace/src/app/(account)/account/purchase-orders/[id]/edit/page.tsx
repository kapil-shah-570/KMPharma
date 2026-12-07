"use client"

import { use } from "react"
import { PageHeader } from "@/components/common/page-header"
import { QueryBoundary, FormSkeleton } from "@/components/common/states"
import { POForm } from "@/features/purchase-orders/po-form"
import { purchaseOrders } from "@/features/purchase-orders/api"

export default function EditPOPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const q = purchaseOrders.useOne(id)
  return <QueryBoundary skeleton={<FormSkeleton />} query={q}>{(po) => <><PageHeader title={po.status === "draft" ? `Edit ${po.number}` : `Amend ${po.number}`} /><POForm po={po} /></>}</QueryBoundary>
}
