"use client"

import { use } from "react"
import { PageHeader } from "@/components/common/page-header"
import { QueryBoundary, FormSkeleton } from "@/components/common/states"
import { ContractForm } from "@/features/contracts/contract-form"
import { contracts } from "@/features/contracts/api"

export default function EditContractPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const q = contracts.useOne(id)
  return <QueryBoundary skeleton={<FormSkeleton />} query={q}>{(c) => <><PageHeader title={`Edit ${c.title}`} /><ContractForm contract={c} /></>}</QueryBoundary>
}
