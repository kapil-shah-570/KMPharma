"use client"

import { Suspense } from "react"
import { useSearchParams } from "next/navigation"
import { PageHeader } from "@/components/common/page-header"
import { PageSkeleton, ErrorState } from "@/components/common/states"
import { ProductForm } from "@/features/products/product-form"
import { products } from "@/features/products/api"

function NewProduct() {
  const duplicateId = useSearchParams().get("duplicate") ?? undefined
  const source = products.useOne(duplicateId)
  if (duplicateId && source.isLoading) return <PageSkeleton />
  if (duplicateId && source.error) return <ErrorState error={source.error} onRetry={() => source.refetch()} />
  return (
    <>
      <PageHeader title={duplicateId ? "Duplicate product" : "Add product"} description={duplicateId ? `Creating a copy of ${source.data?.name}` : "Create a new product listing."} />
      <ProductForm duplicateOf={source.data} />
    </>
  )
}

export default function NewProductPage() {
  return <Suspense><NewProduct /></Suspense>
}
