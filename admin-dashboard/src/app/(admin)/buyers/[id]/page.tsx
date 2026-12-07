"use client"

import { use, useState } from "react"
import { Check, Loader2, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { StatCard } from "@/components/common/stat-card"
import { ConfirmDialog } from "@/components/common/confirm-dialog"
import { Can } from "@/components/common/can"
import { EmptyState, QueryBoundary } from "@/components/common/states"
import { DataTable } from "@/components/data-table/data-table"
import { AuditTrail } from "@/components/admin/audit-trail"
import { Facts } from "@/components/admin/facts"
import { LicenseReviewCard } from "@/components/admin/license-review"
import { OrgDecisionBar } from "@/components/admin/org-decision-bar"
import { RiskFlags } from "@/components/admin/risk-flags"
import { buyers, useBuyerControls, useOrgEmployees } from "@/features/admin/orgs"
import { orders } from "@/features/admin/orders"
import { ago, date, humanize, money, num } from "@/lib/format"
import { BUYER_TYPE_LABELS, PERMISSIONS } from "@/lib/permissions"
import type { Buyer, Eligibility } from "@/types/domain"

const ELIG: { key: keyof Eligibility; label: string }[] = [
  { key: "otc", label: "OTC products" }, { key: "prescription", label: "Prescription (Rx)" }, { key: "controlled", label: "Controlled substances" },
  { key: "narcotic", label: "Narcotic & psychotropic" }, { key: "wholesaleResale", label: "Wholesale for resale" },
]

function Permissions({ b }: { b: Buyer }) {
  const c = useBuyerControls(b.id)
  const [ov, setOv] = useState<Partial<Eligibility>>(b.eligibilityOverrides ?? {})
  const [limits, setLimits] = useState(b.purchaseLimits ?? {})
  const [reason, setReason] = useState("")
  const [lReason, setLReason] = useState("")
  const effective = (k: keyof Eligibility) => b.eligibility[k] && ov[k] !== false
  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
      <Card>
        <CardHeader><CardTitle className="text-base">Purchase permissions</CardTitle><CardDescription>License-derived eligibility can only be restricted here, never expanded. To expand, verify an appropriate license.</CardDescription></CardHeader>
        <CardContent className="space-y-3">
          {ELIG.map((e) => (
            <div key={e.key} className="flex items-center justify-between gap-3 rounded-lg border p-3 text-sm">
              <div><p className="font-medium">{e.label}</p><p className="text-xs text-muted-foreground">From licenses: {b.eligibility[e.key] ? <span className="text-emerald-700">eligible</span> : "not eligible"}</p></div>
              <div className="flex items-center gap-2">{effective(e.key) ? <Check className="size-4 text-emerald-600" /> : <X className="size-4 text-muted-foreground" />}
                <Switch aria-label={`Allow ${e.label}`} disabled={!b.eligibility[e.key]} checked={effective(e.key)} onCheckedChange={(v) => setOv((o) => ({ ...o, [e.key]: v ? undefined : false }))} />
              </div>
            </div>
          ))}
          <Can permission={PERMISSIONS.buyersLimits}>
            <Label htmlFor="er">Reason for change</Label>
            <Textarea id="er" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
            <div className="flex justify-end"><Button disabled={reason.trim().length < 5 || c.eligibility.isPending} onClick={() => c.eligibility.mutate({ overrides: ov, reason: reason.trim() }, { onSuccess: () => setReason("") })}>{c.eligibility.isPending && <Loader2 className="animate-spin" />} Save permissions</Button></div>
          </Can>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle className="text-base">Purchase limits</CardTitle><CardDescription>Where authorized by regulation or risk policy. Leave blank for no platform limit.</CardDescription></CardHeader>
        <CardContent className="space-y-3">
          {([["monthlyValue", "Monthly purchase value"], ["perOrderValue", "Maximum per order"], ["controlledMonthlyQty", "Controlled substances — monthly units"]] as const).map(([k, l]) => (
            <div key={k} className="space-y-1"><Label htmlFor={k}>{l}</Label><Input id={k} type="number" min={0} value={limits[k] ?? ""} onChange={(e) => setLimits((x) => ({ ...x, [k]: e.target.value === "" ? undefined : Number(e.target.value) }))} /></div>
          ))}
          <Can permission={PERMISSIONS.buyersLimits}>
            <Label htmlFor="lr">Reason</Label>
            <Textarea id="lr" rows={2} value={lReason} onChange={(e) => setLReason(e.target.value)} />
            <div className="flex justify-end"><Button disabled={lReason.trim().length < 5 || c.limits.isPending} onClick={() => c.limits.mutate({ limits, reason: lReason.trim() }, { onSuccess: () => setLReason("") })}>{c.limits.isPending && <Loader2 className="animate-spin" />} Save limits</Button></div>
          </Can>
        </CardContent>
      </Card>
    </div>
  )
}

function Branches({ b }: { b: Buyer }) {
  const c = useBuyerControls(b.id)
  if (!b.branches.length) return <EmptyState title="No branches" />
  return (
    <ul className="space-y-2">
      {b.branches.map((br) => (
        <li key={br.id} className="flex flex-wrap items-center gap-3 rounded-lg border p-3 text-sm">
          <div className="flex-1"><p className="font-medium">{br.name} <span className="font-mono text-xs text-muted-foreground">{br.code}</span></p><p className="text-xs text-muted-foreground">{br.city}{br.licenseNumber ? ` · License ${br.licenseNumber}` : " · No branch license on file"}</p></div>
          <StatusBadge status={br.status} />
          <Can permission={PERMISSIONS.buyersVerify}>
            {br.status === "pending" && <ConfirmDialog title={`Approve branch ${br.name}?`} description="Verify the branch's own dispensing license first." confirmLabel="Approve" reasonLabel="Notes" onConfirm={(r) => c.branch.mutateAsync({ branchId: br.id, action: "approve", reason: r! })} trigger={<Button size="sm">Approve</Button>} />}
            {br.status === "active" && <ConfirmDialog title={`Suspend branch ${br.name}?`} destructive confirmLabel="Suspend" reasonLabel="Reason" onConfirm={(r) => c.branch.mutateAsync({ branchId: br.id, action: "suspend", reason: r! })} trigger={<Button size="sm" variant="outline">Suspend</Button>} />}
            {br.status === "suspended" && <ConfirmDialog title="Reactivate branch?" confirmLabel="Reactivate" reasonLabel="Reason" onConfirm={(r) => c.branch.mutateAsync({ branchId: br.id, action: "reactivate", reason: r! })} trigger={<Button size="sm" variant="outline">Reactivate</Button>} />}
          </Can>
        </li>
      ))}
    </ul>
  )
}

export default function BuyerDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const q = buyers.useOne(id)
  const ords = orders.useList({ buyerId: id, limit: 20, sort: "-placedAt" })
  const emps = useOrgEmployees("buyers", id)
  return (
    <QueryBoundary query={q}>
      {(b) => (
        <>
          <PageHeader
            title={<span className="flex flex-wrap items-center gap-2">{b.legalName} <StatusBadge status={b.status} /></span>}
            description={`${BUYER_TYPE_LABELS[b.type]} · registered ${date(b.createdAt)} · risk score ${b.riskScore}`}
            actions={<OrgDecisionBar kind="buyers" id={b.id} name={b.legalName} status={b.status} licenses={b.licenses} verifyPermission={PERMISSIONS.buyersVerify} suspendPermission={PERMISSIONS.buyersSuspend} docOptions={["Pharmacy license", "Institutional / hospital license", "Wholesale license", "Narcotic license", "Business registration", "PAN/VAT certificate", "Pharmacist registration", "Branch licenses"]} />}
          />
          {b.statusReason && <p className="mb-4 rounded-lg border bg-amber-50 p-3 text-sm text-amber-900"><b>Status note:</b> {b.statusReason}</p>}
          <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Orders" value={num(b.stats.orders)} />
            <StatCard label="Total spend" value={money(b.stats.spend)} />
            <StatCard label="Employees" value={num(b.stats.employees)} />
            <StatCard label="Last order" value={b.stats.lastOrderAt ? ago(b.stats.lastOrderAt) : "—"} />
          </div>
          <Tabs defaultValue={b.status === "pending" ? "licenses" : "profile"}>
            <TabsList className="flex-wrap">
              <TabsTrigger value="profile">Organization</TabsTrigger>
              <TabsTrigger value="licenses">Licenses ({b.licenses.length})</TabsTrigger>
              <TabsTrigger value="branches">Branches ({b.branches.length})</TabsTrigger>
              <TabsTrigger value="permissions">Permissions & limits</TabsTrigger>
              <TabsTrigger value="transactions">Transactions</TabsTrigger>
              <TabsTrigger value="employees">Employees</TabsTrigger>
              <TabsTrigger value="risk">Risk ({b.riskFlags.filter((f) => f.status === "open").length})</TabsTrigger>
              <TabsTrigger value="audit">Decision history</TabsTrigger>
            </TabsList>
            <TabsContent value="profile" className="mt-4"><Card><CardContent className="space-y-6">
              <Facts items={[["Legal name", b.legalName], ["Type", BUYER_TYPE_LABELS[b.type]], ["Registration no.", b.registrationNumber], ["PAN / VAT", b.panVatNumber], ["Email", b.email], ["Phone", b.phone], ["Address", [b.address.line1, b.address.city, b.address.district, b.address.province].join(", ")]]} />
              <Facts items={[["Contact person", `${b.contactPerson.name} (${b.contactPerson.designation})`], ["Contact email", b.contactPerson.email], ["Contact phone", b.contactPerson.phone]]} />
            </CardContent></Card></TabsContent>
            <TabsContent value="licenses" className="mt-4 space-y-3">{b.licenses.length === 0 ? <EmptyState title="No documents uploaded" /> : b.licenses.map((l) => <LicenseReviewCard key={l.id} l={l} permission={PERMISSIONS.buyersVerify} />)}</TabsContent>
            <TabsContent value="branches" className="mt-4"><Branches b={b} /></TabsContent>
            <TabsContent value="permissions" className="mt-4"><Permissions b={b} /></TabsContent>
            <TabsContent value="transactions" className="mt-4">
              <DataTable query={ords} rowHref={(o) => `/orders/${o.id}`} columns={[
                { key: "n", header: "Order", cell: (o) => <span className="font-medium">{o.number}</span> },
                { key: "s", header: "Sellers", cell: (o) => o.subOrders.map((s) => s.seller.name).join(", ") },
                { key: "d", header: "Placed", cell: (o) => date(o.placedAt) },
                { key: "t", header: "Total", align: "right", cell: (o) => money(o.total) },
                { key: "p", header: "Payment", cell: (o) => <StatusBadge status={o.paymentStatus} /> },
                { key: "st", header: "Status", cell: (o) => <StatusBadge status={o.status} /> },
              ]} empty={{ title: "No transactions" }} />
            </TabsContent>
            <TabsContent value="employees" className="mt-4">
              <DataTable query={{ data: emps.data && { items: emps.data, meta: { page: 1, limit: 100, total: emps.data.length, totalPages: 1 } }, isLoading: emps.isLoading, error: emps.error, refetch: emps.refetch }} columns={[
                { key: "n", header: "Name", cell: (e) => <div><p className="font-medium">{e.name}</p><p className="text-xs text-muted-foreground">{e.email}</p></div> },
                { key: "r", header: "Role", cell: (e) => humanize(e.role) },
                { key: "l", header: "Last login", cell: (e) => (e.lastLoginAt ? ago(e.lastLoginAt) : "Never") },
                { key: "s", header: "Status", cell: (e) => <StatusBadge status={e.status} /> },
              ]} empty={{ title: "No employees" }} />
            </TabsContent>
            <TabsContent value="risk" className="mt-4"><RiskFlags orgType="buyers" orgId={b.id} flags={b.riskFlags} permission={PERMISSIONS.buyersVerify} /></TabsContent>
            <TabsContent value="audit" className="mt-4"><Card><CardContent><AuditTrail type="buyer" id={b.id} /></CardContent></Card></TabsContent>
          </Tabs>
        </>
      )}
    </QueryBoundary>
  )
}
