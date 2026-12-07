"use client"

import { use } from "react"
import { PageHeader } from "@/components/common/page-header"
import { QueryBoundary, FormSkeleton } from "@/components/common/states"
import { ProductForm } from "@/features/products/product-form"
import { products } from "@/features/products/api"

export default function EditProductPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const q = products.useOne(id)
  return (
    <QueryBoundary skeleton={<FormSkeleton />} query={q}>
      {(p) => (
        <>
          <PageHeader title={`Edit ${p.name}`} description={p.status === "active" ? "Changes to regulated fields may require re-approval." : undefined} />
          <ProductForm product={p} />
        </>
      )}
    </QueryBoundary>
  )
}
