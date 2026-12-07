"use client"

import { Suspense } from "react"
import Link from "next/link"
import { BadgeCheck } from "lucide-react"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { DataTable } from "@/components/data-table/data-table"
import { DataToolbar, opts } from "@/components/data-table/toolbar"
import { ExportButton } from "@/components/data-table/export-button"
import { customers } from "@/features/customers/api"
import { useListParams } from "@/hooks/use-list-params"
import { date, money, num } from "@/lib/format"

function Customers() {
  const { params, setParams } = useListParams({ sort: "-lastOrderAt" })
  const list = customers.useList(params)
  return (
    <>
      <DataToolbar params={params} setParams={setParams} searchPlaceholder="Search name, license or email…" filters={[
        { key: "type", label: "Type", options: [{ value: "pharmacy", label: "Pharmacies" }, { value: "hospital", label: "Hospitals" }, { value: "clinic", label: "Clinics" }, { value: "distributor", label: "Authorized distributors" }, { value: "wholesaler", label: "Wholesale dealers" }] },
        { key: "creditStatus", label: "Credit", options: opts(["none", "requested", "approved", "suspended"]) },
        { key: "hasOutstanding", label: "Balance", options: [{ value: "true", label: "Has outstanding balance" }] },
      ]}>
        <ExportButton onExport={(f) => customers.exportFile(params, f)} />
      </DataToolbar>
      <DataTable
        query={list}
        params={params}
        setParams={setParams}
        rowHref={(c) => `/customers/${c.id}`}
        columns={[
          { key: "n", header: "Customer", sort: "name", cell: (c) => <div className="min-w-48"><Link href={`/customers/${c.id}`} className="inline-flex items-center gap-1 font-medium hover:underline">{c.name} {c.verified && <BadgeCheck className="size-4 text-primary" aria-label="Verified" />}</Link><p className="text-xs text-muted-foreground">{c.address ? `${c.address.city}, ${c.address.district}` : c.email}</p></div> },
          { key: "t", header: "Type", cell: (c) => <span className="capitalize">{c.type}</span> },
          { key: "o", header: "Orders", sort: "totalOrders", align: "right", hideOnMobile: true, cell: (c) => num(c.totalOrders) },
          { key: "sp", header: "Total spend", sort: "totalSpend", align: "right", cell: (c) => money(c.totalSpend) },
          { key: "bal", header: "Outstanding", sort: "outstandingBalance", align: "right", hideOnMobile: true, cell: (c) => <span className={c.outstandingBalance > 0 ? "font-medium text-amber-700" : ""}>{money(c.outstandingBalance)}</span> },
          { key: "cr", header: "Credit", hideOnMobile: true, cell: (c) => c.creditStatus && c.creditStatus !== "none" ? <StatusBadge status={c.creditStatus} /> : "—" },
          { key: "l", header: "Last order", sort: "lastOrderAt", hideOnMobile: true, cell: (c) => date(c.lastOrderAt) },
        ]}
        empty={{ title: "No customers yet", description: "Verified pharmacies, hospitals, clinics and distributors who order from you appear here." }}
      />
    </>
  )
}

export default function CustomersPage() {
  return (
    <>
      <PageHeader title="Customers" description="Verified buyers who have ordered from or engaged with your company." />
      <Suspense><Customers /></Suspense>
    </>
  )
}
