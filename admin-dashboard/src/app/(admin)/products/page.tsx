"use client"

import { Suspense } from "react"
import Link from "next/link"
import { Copy, Lock } from "lucide-react"
import { Button } from "@/components/ui/button"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { Can } from "@/components/common/can"
import { DataTable } from "@/components/data-table/data-table"
import { DataToolbar, opts } from "@/components/data-table/toolbar"
import { ExportButton } from "@/components/data-table/export-button"
import { categories, products, useProductModeration } from "@/features/admin/catalog"
import { useListParams } from "@/hooks/use-list-params"
import { ago, humanize, money } from "@/lib/format"
import { PERMISSIONS } from "@/lib/permissions"

function Products() {
  const { params, setParams } = useListParams({ sort: "-submittedAt" })
  const list = products.useList(params)
  const cats = categories.useList({ limit: 200 })
  const m = useProductModeration()
  return (
    <>
      <DataToolbar params={params} setParams={setParams} searchPlaceholder="Name, generic, SKU, GTIN, registration no…" filters={[
        { key: "status", label: "Status", options: opts(["pending_approval", "active", "inactive", "rejected", "suspended", "discontinued"]) },
        { key: "registration", label: "Registration", options: opts(["unverified", "verified", "invalid", "expired"]) },
        { key: "prescriptionClass", label: "Rx class", options: opts(["otc", "prescription", "controlled", "narcotic"]) },
        { key: "restricted", label: "Restriction", options: [{ value: "true", label: "Restricted" }] },
        { key: "categoryId", label: "Category", options: (cats.data?.items ?? []).map((c) => ({ value: c.id, label: c.name })) },
      ]}>
        <Button asChild variant="outline"><Link href="/products/duplicates"><Copy /> Duplicates</Link></Button>
        <ExportButton onExport={(f) => products.exportFile(params, f)} />
      </DataToolbar>
      <DataTable query={list} params={params} setParams={setParams} rowHref={(p) => `/products/${p.id}`} selectable
        bulkActions={(rows, clear) => (
          <Can permission={PERMISSIONS.productsModerate}>
            <Button size="sm" onClick={async () => { for (const r of rows.filter((x) => x.status === "pending_approval" && x.registration?.status === "verified")) await m.approve.mutateAsync({ id: r.id }); clear() }}>Approve eligible ({rows.filter((x) => x.status === "pending_approval" && x.registration?.status === "verified").length})</Button>
          </Can>
        )}
        columns={[
          { key: "n", header: "Product", cell: (p) => <div className="min-w-52"><Link href={`/products/${p.id}`} className="inline-flex items-center gap-1 font-medium hover:underline">{p.name}{p.restricted && <Lock className="size-3.5 text-destructive" aria-label="Restricted" />}</Link><p className="text-xs text-muted-foreground">{p.genericName} · {p.strength} · {p.dosageForm} · {p.packageSize}</p></div> },
          { key: "c", header: "Company", cell: (p) => <Link href={`/companies/${p.company.id}`} className="hover:underline">{p.company.name}</Link> },
          { key: "rx", header: "Class", hideOnMobile: true, cell: (p) => humanize(p.prescriptionClass) },
          { key: "reg", header: "Registration", cell: (p) => <div className="text-xs"><StatusBadge status={p.registration?.status === "verified" ? "verified" : p.registration?.status === "invalid" ? "rejected" : p.registration?.status === "expired" ? "expired" : "pending"} label={humanize(p.registration?.status ?? "unverified")} /><p className="mt-0.5 font-mono text-muted-foreground">{p.registrationNumber ?? "none"}</p></div> },
          { key: "dup", header: "Duplicate", align: "right", hideOnMobile: true, cell: (p) => (p.duplicateScore && p.duplicateScore >= 0.8 ? <StatusBadge tone="warning" label={`${Math.round(p.duplicateScore * 100)}%`} /> : "—") },
          { key: "pr", header: "Wholesale", align: "right", hideOnMobile: true, cell: (p) => money(p.wholesalePrice) },
          { key: "sub", header: "Submitted", sort: "submittedAt", hideOnMobile: true, cell: (p) => (p.submittedAt ? ago(p.submittedAt) : "—") },
          { key: "s", header: "Status", cell: (p) => <StatusBadge status={p.status} /> },
        ]} empty={{ title: "No products match" }} />
    </>
  )
}

export default function ProductsPage() {
  return <><PageHeader title="Product catalogue" description="Moderate listings, verify registrations and control restricted medicines." /><Suspense><Products /></Suspense></>
}
