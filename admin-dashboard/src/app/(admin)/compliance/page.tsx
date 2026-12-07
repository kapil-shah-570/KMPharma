"use client"

import Link from "next/link"
import { AlertTriangle, CalendarClock, FileCheck2, FileWarning, Lock, PackageSearch, RotateCcw, ShieldAlert, ShieldCheck, ShieldX } from "lucide-react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { PageHeader } from "@/components/common/page-header"
import { StatCard } from "@/components/common/stat-card"
import { StatusBadge } from "@/components/common/status-badge"
import { DataTable } from "@/components/data-table/data-table"
import { useComplianceSummary } from "@/features/admin/compliance"
import { licenses, useAuditChain } from "@/features/admin/shared"
import { date, humanize } from "@/lib/format"
import { differenceInDays, parseISO } from "date-fns"

export default function ComplianceOverview() {
  const s = useComplianceSummary()
  const chain = useAuditChain()
  const expiring = licenses.useList({ expiringWithin: 30, status: "verified", sort: "expiresAt", limit: 10 })
  const d = s.data
  const L = s.isLoading
  return (
    <div className="space-y-6">
      <PageHeader title="Regulatory & compliance" description="Licenses, registrations, restricted products, suspicious activity and audit integrity." />
      <Card className={chain.data && !chain.data.intact ? "border-red-300 bg-red-50" : ""}>
        <CardContent className="flex flex-wrap items-center gap-3">
          {chain.data?.intact === false ? <ShieldX className="size-6 text-destructive" /> : <ShieldCheck className="size-6 text-emerald-600" />}
          <div className="flex-1 text-sm">
            <p className="font-medium">{chain.isLoading ? "Checking audit log integrity…" : chain.data?.intact ? "Audit log hash chain intact" : chain.data ? `Audit chain broken at entry #${chain.data.firstBrokenSeq}` : "Audit integrity unavailable"}</p>
            {chain.data && <p className="text-xs text-muted-foreground">Verified through entry #{chain.data.checkedThrough} at {date(chain.data.checkedAt, "dd MMM yyyy, HH:mm")}</p>}
          </div>
          <Link href="/audit" className="text-sm font-medium text-primary hover:underline">Open audit log</Link>
        </CardContent>
      </Card>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Licenses awaiting review" value={d?.pendingLicenseReviews ?? 0} icon={FileCheck2} tone="warning" loading={L} href="/compliance/licenses" />
        <StatCard label="Licenses expiring (30d)" value={d?.licensesExpiring30d ?? 0} icon={CalendarClock} tone="warning" loading={L} href="/compliance/licenses?expiringWithin=30&status=verified" />
        <StatCard label="Expired licenses" value={d?.expiredLicenses ?? 0} icon={FileWarning} tone="danger" loading={L} href="/compliance/licenses?status=expired" />
        <StatCard label="Registrations to verify" value={d?.pendingRegistrations ?? 0} icon={PackageSearch} tone="warning" loading={L} href="/compliance/registrations" />
        <StatCard label="Registrations expiring (30d)" value={d?.registrationsExpiring30d ?? 0} icon={AlertTriangle} tone="warning" loading={L} href="/compliance/registrations?expiringWithin=30" />
        <StatCard label="Restricted products" value={d?.restrictedProducts ?? 0} icon={Lock} loading={L} href="/products?restricted=true" />
        <StatCard label="Suspicious transactions" value={d?.openSuspicious ?? 0} icon={ShieldAlert} tone="danger" loading={L} href="/compliance/suspicious" />
        <StatCard label="Open recalls" value={d?.openRecalls ?? 0} icon={RotateCcw} tone="danger" loading={L} href="/recalls" />
      </div>
      <Card>
        <CardHeader><CardTitle className="text-base">Verified licenses expiring soon</CardTitle></CardHeader>
        <CardContent>
          <DataTable query={expiring} columns={[
            { key: "o", header: "Organization", cell: (l) => <Link href={`/${l.orgType === "company" ? "companies" : "buyers"}/${l.orgId}`} className="font-medium hover:underline">{l.orgName}</Link> },
            { key: "t", header: "License", cell: (l) => `${humanize(l.type)} · ${l.number}` },
            { key: "k", header: "Side", cell: (l) => <StatusBadge tone={l.orgType === "company" ? "primary" : "info"} label={l.orgType === "company" ? "Seller" : "Buyer"} /> },
            { key: "e", header: "Expires", cell: (l) => { const dd = l.expiresAt ? differenceInDays(parseISO(l.expiresAt), new Date()) : null; return <span className={dd !== null && dd < 14 ? "text-destructive" : "text-amber-700"}>{date(l.expiresAt)}{dd !== null ? ` (${dd}d)` : ""}</span> } },
          ]} empty={{ title: "Nothing expiring in the next 30 days" }} />
        </CardContent>
      </Card>
    </div>
  )
}
