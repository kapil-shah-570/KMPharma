"use client"

import { Suspense } from "react"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { DataTable } from "@/components/data-table/data-table"
import { DataToolbar, opts } from "@/components/data-table/toolbar"
import { products } from "@/features/admin/catalog"
import { useListParams } from "@/hooks/use-list-params"
import { date, humanize } from "@/lib/format"

function Registrations() {
  const { params, setParams } = useListParams({ registration: "unverified", sort: "submittedAt" })
  const list = products.useList(params)
  return (
    <>
      <DataToolbar params={params} setParams={setParams} searchPlaceholder="Product or registration number…" filters={[
        { key: "registration", label: "Registration", options: opts(["unverified", "verified", "invalid", "expired"]) },
        { key: "expiringWithin", label: "Expiry", options: [{ value: "30", label: "Within 30 days" }, { value: "90", label: "Within 90 days" }] },
        { key: "prescriptionClass", label: "Class", options: opts(["otc", "prescription", "controlled", "narcotic"]) },
      ]} />
      <DataTable query={list} params={params} setParams={setParams} columns={[
        { key: "p", header: "Product", cell: (p) => <div><p className="font-medium">{p.name}</p><p className="text-xs text-muted-foreground">{p.genericName} · {p.strength} · {humanize(p.dosageForm)}</p></div> },
        { key: "c", header: "Company", cell: (p) => p.company.name },
        { key: "r", header: "Registration no.", cell: (p) => <span className="font-mono text-xs">{p.registrationNumber ?? "Missing"}</span> },
        { key: "cl", header: "Class", hideOnMobile: true, cell: (p) => humanize(p.prescriptionClass) },
        { key: "e", header: "Valid until", cell: (p) => date(p.registration?.expiresAt) },
        { key: "s", header: "Status", cell: (p) => <StatusBadge status={p.registration?.status === "verified" ? "verified" : p.registration?.status === "invalid" ? "rejected" : p.registration?.status === "expired" ? "expired" : "pending"} label={humanize(p.registration?.status ?? "unverified")} /> },
        { key: "a", header: <span className="sr-only">Review</span>, align: "right", cell: (p) => <Button asChild size="sm" variant="outline"><Link href={`/products/${p.id}`}>Review</Link></Button> },
      ]} empty={{ title: "No registrations to review" }} />
    </>
  )
}

export default function RegistrationsPage() { return <><PageHeader title="Product registrations" description="Verify registration numbers against the national drug register and track expiry." /><Suspense><Registrations /></Suspense></> }
