"use client"

import { Suspense } from "react"
import Link from "next/link"
import { ChevronLeft, ChevronRight } from "lucide-react"
import { Button } from "@/components/ui/button"
import { PageHeader } from "@/components/common/page-header"
import { EmptyState, ErrorState, PageSkeleton } from "@/components/common/states"
import { DataToolbar, opts } from "@/components/data-table/toolbar"
import { LicenseReviewCard } from "@/components/admin/license-review"
import { licenses } from "@/features/admin/shared"
import { useListParams } from "@/hooks/use-list-params"
import { num } from "@/lib/format"
import { PERMISSIONS } from "@/lib/permissions"

function Queue() {
  const { params, setParams } = useListParams({ status: "pending", sort: "submittedAt", limit: 20 })
  const q = licenses.useList(params)
  const meta = q.data?.meta
  return (
    <>
      <DataToolbar params={params} setParams={setParams} searchPlaceholder="Organization or license number…" filters={[
        { key: "status", label: "Status", options: opts(["pending", "verified", "rejected", "expired"]) },
        { key: "orgType", label: "Side", options: [{ value: "company", label: "Sellers" }, { value: "buyer", label: "Buyers" }] },
        { key: "type", label: "Type", options: opts(["manufacturing_license", "distribution_license", "gmp_certificate", "product_registration", "pharmacy_license", "institutional_license", "wholesale_license", "narcotic_license", "business_license", "other_certificate"]) },
        { key: "expiringWithin", label: "Expiry", options: [{ value: "30", label: "Within 30 days" }, { value: "90", label: "Within 90 days" }] },
      ]} />
      {q.isLoading ? <PageSkeleton rows={4} /> : q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data?.items.length ? <EmptyState title="Queue is clear" /> : (
        <div className="space-y-3">
          {q.data.items.map((l) => (
            <div key={l.id} className="space-y-1">
              <Link href={`/${l.orgType === "company" ? "companies" : "buyers"}/${l.orgId}`} className="text-sm font-medium text-primary hover:underline">{l.orgName} <span className="text-xs text-muted-foreground">({l.orgType === "company" ? "seller" : "buyer"})</span></Link>
              <LicenseReviewCard l={l} permission={l.orgType === "company" ? PERMISSIONS.companiesVerify : PERMISSIONS.buyersVerify} />
            </div>
          ))}
        </div>
      )}
      {meta && meta.totalPages > 1 && (
        <div className="mt-6 flex items-center justify-center gap-2">
          <Button variant="outline" size="sm" disabled={meta.page <= 1} onClick={() => setParams({ page: meta.page - 1 }, { resetPage: false })}><ChevronLeft /> Previous</Button>
          <span className="text-sm">Page {meta.page} of {meta.totalPages} · {num(meta.total)}</span>
          <Button variant="outline" size="sm" disabled={meta.page >= meta.totalPages} onClick={() => setParams({ page: meta.page + 1 }, { resetPage: false })}>Next <ChevronRight /></Button>
        </div>
      )}
    </>
  )
}

export default function LicenseQueuePage() { return <><PageHeader title="License reviews" description="Independently confirm each license with the issuing authority before verifying." /><Suspense><Queue /></Suspense></> }
