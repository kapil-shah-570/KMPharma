"use client"

import { use } from "react"
import Link from "next/link"
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import { Building2 } from "lucide-react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { StatCard } from "@/components/common/stat-card"
import { EmptyState, QueryBoundary } from "@/components/common/states"
import { ChartCard, tooltipStyle } from "@/components/charts/chart-card"
import { DataTable } from "@/components/data-table/data-table"
import { AuditTrail } from "@/components/admin/audit-trail"
import { Facts } from "@/components/admin/facts"
import { LicenseReviewCard } from "@/components/admin/license-review"
import { OrgDecisionBar } from "@/components/admin/org-decision-bar"
import { RiskFlags } from "@/components/admin/risk-flags"
import { companies, useCompanyPerformance, useOrgEmployees } from "@/features/admin/orgs"
import { products } from "@/features/admin/catalog"
import { orders } from "@/features/admin/orders"
import { ago, compactMoney, date, humanize, money, num, pct } from "@/lib/format"
import { PERMISSIONS } from "@/lib/permissions"

function Performance({ id }: { id: string }) {
  const q = useCompanyPerformance(id)
  const d = q.data
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <StatCard label="Fulfilment rate" value={pct(d?.fulfilmentRate)} loading={q.isLoading} />
        <StatCard label="On-time delivery" value={pct(d?.onTimeRate)} loading={q.isLoading} />
        <StatCard label="Cancellation rate" value={pct(d?.cancellationRate)} tone="warning" loading={q.isLoading} />
        <StatCard label="Dispute rate" value={pct(d?.disputeRate)} tone="danger" loading={q.isLoading} />
        <StatCard label="Buyer rating" value={d?.avgRating?.toFixed(1) ?? "—"} loading={q.isLoading} />
      </div>
      <ChartCard title="Monthly sales" loading={q.isLoading} empty={!d?.monthly.length}>
        <ResponsiveContainer>
          <BarChart data={d?.monthly}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
            <XAxis dataKey="month" fontSize={12} tickLine={false} axisLine={false} />
            <YAxis tickFormatter={(v) => compactMoney(v)} fontSize={12} tickLine={false} axisLine={false} width={70} />
            <Tooltip {...tooltipStyle} formatter={(v, n) => (n === "GMV" ? money(Number(v)) : num(Number(v)))} />
            <Bar dataKey="gmv" name="GMV" fill="var(--chart-1)" radius={[4, 4, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </ChartCard>
    </div>
  )
}

function Employees({ id }: { id: string }) {
  const q = useOrgEmployees("companies", id)
  return (
    <DataTable
      query={{ data: q.data && { items: q.data, meta: { page: 1, limit: q.data.length, total: q.data.length, totalPages: 1 } }, isLoading: q.isLoading, error: q.error, refetch: q.refetch }}
      columns={[
        { key: "n", header: "Name", cell: (e) => <div><p className="font-medium">{e.name}</p><p className="text-xs text-muted-foreground">{e.email}</p></div> },
        { key: "r", header: "Role", cell: (e) => humanize(e.role) },
        { key: "2", header: "2FA", cell: (e) => (e.twoFactorEnabled ? <StatusBadge tone="success" label="On" /> : <StatusBadge tone="warning" label="Off" />) },
        { key: "l", header: "Last login", cell: (e) => (e.lastLoginAt ? ago(e.lastLoginAt) : "Never") },
        { key: "s", header: "Status", cell: (e) => <StatusBadge status={e.status} /> },
      ]}
      empty={{ title: "No employees" }}
    />
  )
}

export default function CompanyDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const q = companies.useOne(id)
  const prods = products.useList({ companyId: id, limit: 20, sort: "-updatedAt" })
  const ords = orders.useList({ sellerId: id, limit: 20, sort: "-placedAt" })
  return (
    <QueryBoundary query={q}>
      {(c) => (
        <>
          <PageHeader
            title={<span className="flex flex-wrap items-center gap-2">{c.legalName} <StatusBadge status={c.status} /></span>}
            description={`${humanize(c.type)} · registered ${date(c.createdAt)}${c.verifiedAt ? ` · verified ${date(c.verifiedAt)}` : ""}`}
            actions={<OrgDecisionBar kind="companies" id={c.id} name={c.legalName} status={c.status} licenses={c.licenses} verifyPermission={PERMISSIONS.companiesVerify} suspendPermission={PERMISSIONS.companiesSuspend} docOptions={["Manufacturing license", "Distribution license", "GMP certificate", "Company registration certificate", "PAN/VAT certificate", "Authorized signatory ID", "Product registration certificates"]} />}
          />
          {c.statusReason && <p role="status" className="mb-4 rounded-lg border bg-amber-50 p-3 text-sm text-amber-900"><b>Status note:</b> {c.statusReason}</p>}
          <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
            <StatCard label="Products" value={`${num(c.stats.activeProducts)} / ${num(c.stats.products)}`} hint="active / total" />
            <StatCard label="Orders" value={num(c.stats.orders)} />
            <StatCard label="GMV" value={money(c.stats.gmv)} />
            <StatCard label="Employees" value={num(c.stats.employees)} />
            <StatCard label="Plan" value={c.plan?.name ?? "—"} />
          </div>
          <Tabs defaultValue={c.status === "pending" || c.status === "documents_requested" ? "licenses" : "profile"}>
            <TabsList className="flex-wrap">
              <TabsTrigger value="profile">Profile</TabsTrigger>
              <TabsTrigger value="licenses">Licenses & documents ({c.licenses.length})</TabsTrigger>
              <TabsTrigger value="products">Products</TabsTrigger>
              <TabsTrigger value="orders">Orders</TabsTrigger>
              <TabsTrigger value="performance">Sales performance</TabsTrigger>
              <TabsTrigger value="employees">Employees</TabsTrigger>
              <TabsTrigger value="risk">Risk ({c.riskFlags.filter((f) => f.status === "open").length})</TabsTrigger>
              <TabsTrigger value="audit">Decision history</TabsTrigger>
            </TabsList>
            <TabsContent value="profile" className="mt-4">
              <Card><CardHeader><CardTitle className="flex items-center gap-2 text-base"><Building2 className="size-4" /> Company profile</CardTitle></CardHeader><CardContent className="space-y-6">
                <Facts items={[["Legal name", c.legalName], ["Registration no.", c.registrationNumber], ["PAN / VAT", c.panVatNumber], ["Official email", c.officialEmail], ["Phone", c.phone], ["Website", c.website], ["Address", [c.address.line1, c.address.city, c.address.district, c.address.province, c.address.country].filter(Boolean).join(", ")]]} />
                <Facts items={[["Contact person", `${c.contactPerson.name} (${c.contactPerson.designation})`], ["Contact email", c.contactPerson.email], ["Contact phone", c.contactPerson.phone]]} />
              </CardContent></Card>
            </TabsContent>
            <TabsContent value="licenses" className="mt-4 space-y-3">
              <p className="text-sm text-muted-foreground">Verify each document against the issuing authority. Uploaded files alone do not establish validity.</p>
              {c.licenses.length === 0 ? <EmptyState title="No documents uploaded" /> : c.licenses.map((l) => <LicenseReviewCard key={l.id} l={l} permission={PERMISSIONS.companiesVerify} />)}
            </TabsContent>
            <TabsContent value="products" className="mt-4">
              <DataTable query={prods} rowHref={(p) => `/products/${p.id}`} columns={[
                { key: "n", header: "Product", cell: (p) => <div><p className="font-medium">{p.name}</p><p className="text-xs text-muted-foreground">{p.genericName} · {p.strength}</p></div> },
                { key: "r", header: "Registration", cell: (p) => <StatusBadge status={p.registration?.status === "verified" ? "verified" : p.registration?.status ?? "pending"} label={humanize(p.registration?.status ?? "unverified")} /> },
                { key: "s", header: "Status", cell: (p) => <StatusBadge status={p.status} /> },
              ]} empty={{ title: "No products" }} />
              <p className="mt-2 text-right text-sm"><Link className="text-primary hover:underline" href={`/products?companyId=${c.id}`}>View all products</Link></p>
            </TabsContent>
            <TabsContent value="orders" className="mt-4">
              <DataTable query={ords} rowHref={(o) => `/orders/${o.id}`} columns={[
                { key: "n", header: "Order", cell: (o) => <span className="font-medium">{o.number}</span> },
                { key: "b", header: "Buyer", cell: (o) => o.buyer.name },
                { key: "d", header: "Placed", cell: (o) => date(o.placedAt) },
                { key: "t", header: "Total", align: "right", cell: (o) => money(o.total) },
                { key: "s", header: "Status", cell: (o) => <StatusBadge status={o.status} /> },
              ]} empty={{ title: "No orders" }} />
            </TabsContent>
            <TabsContent value="performance" className="mt-4"><Performance id={c.id} /></TabsContent>
            <TabsContent value="employees" className="mt-4"><Employees id={c.id} /></TabsContent>
            <TabsContent value="risk" className="mt-4"><RiskFlags orgType="companies" orgId={c.id} flags={c.riskFlags} permission={PERMISSIONS.companiesVerify} /></TabsContent>
            <TabsContent value="audit" className="mt-4"><Card><CardContent><AuditTrail type="company" id={c.id} /></CardContent></Card></TabsContent>
          </Tabs>
        </>
      )}
    </QueryBoundary>
  )
}
