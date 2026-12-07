"use client"

import { Suspense } from "react"
import Link from "next/link"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { DataTable } from "@/components/data-table/data-table"
import { DataToolbar, opts } from "@/components/data-table/toolbar"
import { ExportButton } from "@/components/data-table/export-button"
import { buyers } from "@/features/admin/orgs"
import { useListParams } from "@/hooks/use-list-params"
import { date, money, num } from "@/lib/format"
import { BUYER_TYPE_LABELS } from "@/lib/permissions"
import { cn } from "@/lib/utils"

function Buyers() {
  const { params, setParams } = useListParams({ sort: "-createdAt" })
  const list = buyers.useList(params)
  return (
    <>
      <DataToolbar params={params} setParams={setParams} searchPlaceholder="Name, registration, PAN, license, email…" filters={[
        { key: "type", label: "Type", options: Object.entries(BUYER_TYPE_LABELS).map(([value, label]) => ({ value, label })) },
        { key: "status", label: "Status", options: opts(["pending", "documents_requested", "verified", "rejected", "suspended", "expired"]) },
        { key: "risk", label: "Risk", options: [{ value: "flagged", label: "Open risk flags" }, { value: "high", label: "High risk score" }] },
        { key: "licenseExpiring", label: "License expiry", options: [{ value: "30", label: "Within 30 days" }, { value: "expired", label: "Expired" }] },
      ]} dateFilter={{ label: "Registered" }}>
        <ExportButton onExport={(f) => buyers.exportFile(params, f)} />
      </DataToolbar>
      <DataTable query={list} params={params} setParams={setParams} rowHref={(b) => `/buyers/${b.id}`} columns={[
        { key: "n", header: "Buyer", sort: "legalName", cell: (b) => <div className="min-w-48"><Link href={`/buyers/${b.id}`} className="font-medium hover:underline">{b.legalName}</Link><p className="text-xs text-muted-foreground">{BUYER_TYPE_LABELS[b.type]} · {b.address.city}</p></div> },
        { key: "lic", header: "Licenses", cell: (b) => { const p = b.licenses.filter((l) => l.status === "pending").length; return <span className="text-xs">{b.licenses.filter((l) => l.status === "verified").length}/{b.licenses.length} verified{p > 0 && <span className="block text-amber-700">{p} pending</span>}</span> } },
        { key: "br", header: "Branches", align: "right", hideOnMobile: true, cell: (b) => num(b.branches.length) },
        { key: "e", header: "Eligibility", hideOnMobile: true, cell: (b) => <span className="text-xs">{[b.eligibility.prescription && "Rx", b.eligibility.controlled && "Controlled", b.eligibility.narcotic && "Narcotic", b.eligibility.wholesaleResale && "Resale"].filter(Boolean).join(" · ") || "OTC only"}</span> },
        { key: "sp", header: "Spend", align: "right", sort: "stats.spend", hideOnMobile: true, cell: (b) => money(b.stats.spend) },
        { key: "r", header: "Risk", sort: "riskScore", align: "right", cell: (b) => <span className={cn("font-medium tabular-nums", b.riskScore >= 70 ? "text-destructive" : b.riskScore >= 40 ? "text-amber-700" : "text-muted-foreground")}>{b.riskScore}</span> },
        { key: "d", header: "Registered", hideOnMobile: true, cell: (b) => date(b.createdAt) },
        { key: "s", header: "Status", cell: (b) => <StatusBadge status={b.status} /> },
      ]} empty={{ title: "No buyers match" }} />
    </>
  )
}

export default function BuyersPage() {
  return <><PageHeader title="Buyers" description="Pharmacies, hospitals, clinics, distributors and other licensed institutions." /><Suspense><Buyers /></Suspense></>
}
