"use client"

import { Suspense } from "react"
import Link from "next/link"
import { differenceInDays, parseISO } from "date-fns"
import { Flag } from "lucide-react"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { DataTable } from "@/components/data-table/data-table"
import { DataToolbar, opts } from "@/components/data-table/toolbar"
import { ExportButton } from "@/components/data-table/export-button"
import { companies } from "@/features/admin/orgs"
import { useListParams } from "@/hooks/use-list-params"
import { date, humanize, money, num } from "@/lib/format"
import { cn } from "@/lib/utils"

function Companies() {
  const { params, setParams } = useListParams({ sort: "-createdAt" })
  const list = companies.useList(params)
  return (
    <>
      <DataToolbar params={params} setParams={setParams} searchPlaceholder="Name, registration, PAN/VAT, license no…" filters={[
        { key: "status", label: "Status", options: opts(["pending", "documents_requested", "verified", "rejected", "suspended", "expired"]) },
        { key: "type", label: "Type", options: opts(["manufacturer", "pharmaceutical_company", "authorized_distributor"]) },
        { key: "licenseExpiring", label: "License expiry", options: [{ value: "30", label: "Within 30 days" }, { value: "90", label: "Within 90 days" }, { value: "expired", label: "Expired" }] },
        { key: "risk", label: "Risk", options: [{ value: "flagged", label: "Has open flags" }] },
      ]} dateFilter={{ label: "Registered" }}>
        <ExportButton onExport={(f) => companies.exportFile(params, f)} />
      </DataToolbar>
      <DataTable query={list} params={params} setParams={setParams} rowHref={(c) => `/companies/${c.id}`} columns={[
        { key: "n", header: "Company", sort: "legalName", cell: (c) => <div className="min-w-48"><Link href={`/companies/${c.id}`} className="inline-flex items-center gap-1 font-medium hover:underline">{c.legalName}{c.riskFlags.some((f) => f.status === "open") && <Flag className="size-3.5 text-destructive" aria-label="Risk flagged" />}</Link><p className="text-xs text-muted-foreground">{humanize(c.type)} · PAN {c.panVatNumber}</p></div> },
        { key: "l", header: "Location", hideOnMobile: true, cell: (c) => `${c.address.city}, ${c.address.province}` },
        { key: "lic", header: "Licenses", cell: (c) => { const p = c.licenses.filter((l) => l.status === "pending").length; return <span className="text-xs">{c.licenses.filter((l) => l.status === "verified").length}/{c.licenses.length} verified{p > 0 && <span className="block text-amber-700">{p} pending review</span>}</span> } },
        { key: "e", header: "Next expiry", sort: "nextLicenseExpiry", hideOnMobile: true, cell: (c) => { if (!c.nextLicenseExpiry) return "—"; const d = differenceInDays(parseISO(c.nextLicenseExpiry), new Date()); return <span className={cn(d < 0 ? "text-destructive" : d <= 30 && "text-amber-700")}>{date(c.nextLicenseExpiry)}</span> } },
        { key: "p", header: "Products", align: "right", hideOnMobile: true, cell: (c) => num(c.stats.products) },
        { key: "g", header: "GMV", align: "right", sort: "stats.gmv", hideOnMobile: true, cell: (c) => money(c.stats.gmv) },
        { key: "r", header: "Registered", sort: "createdAt", hideOnMobile: true, cell: (c) => date(c.createdAt) },
        { key: "s", header: "Status", cell: (c) => <StatusBadge status={c.status} /> },
      ]} empty={{ title: "No companies match" }} />
    </>
  )
}

export default function CompaniesPage() {
  return <><PageHeader title="Pharmaceutical companies" description="Verify, monitor and govern sellers." /><Suspense><Companies /></Suspense></>
}
