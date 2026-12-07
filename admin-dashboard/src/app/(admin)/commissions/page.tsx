"use client"

import { Suspense, useState } from "react"
import { Calculator, GitBranch, Loader2, Plus } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { Can } from "@/components/common/can"
import { DataTable } from "@/components/data-table/data-table"
import { DataToolbar, opts } from "@/components/data-table/toolbar"
import { AsyncCombobox } from "@/components/shared/async-combobox"
import { CommissionRuleDialog } from "@/components/admin/commission-rule-dialog"
import { commissionRules, useCommissionPreview } from "@/features/admin/finance"
import { useListParams } from "@/hooks/use-list-params"
import { date, humanize, money } from "@/lib/format"
import { PERMISSIONS } from "@/lib/permissions"

function Preview() {
  const [sellerId, setSeller] = useState("")
  const [categoryId, setCategory] = useState("")
  const [amount, setAmount] = useState(10000)
  const p = useCommissionPreview()
  return (
    <Card>
      <CardHeader><CardTitle className="flex items-center gap-2 text-base"><Calculator className="size-4" /> Commission calculator</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
          <div className="space-y-1"><Label>Seller</Label><AsyncCombobox<{ id: string; legalName: string }> endpoint="/admin/companies" value={sellerId} onChange={setSeller} placeholder="Any seller" toOption={(c) => ({ value: c.id, label: c.legalName })} /></div>
          <div className="space-y-1"><Label>Category</Label><AsyncCombobox<{ id: string; name: string }> endpoint="/admin/catalog/categories" value={categoryId} onChange={setCategory} placeholder="Any category" toOption={(c) => ({ value: c.id, label: c.name })} /></div>
          <div className="space-y-1"><Label htmlFor="am">Line amount</Label><Input id="am" type="number" min={0} value={amount} onChange={(e) => setAmount(Number(e.target.value))} /></div>
          <div className="flex items-end"><Button className="w-full" disabled={p.isPending || amount <= 0} onClick={() => p.mutate({ sellerId: sellerId || undefined, categoryId: categoryId || undefined, amount })}>{p.isPending && <Loader2 className="animate-spin" />} Calculate</Button></div>
        </div>
        {p.data && (
          <div className="rounded-lg border bg-muted/30 p-3 text-sm">
            <p>Rule applied: <b>{p.data.rule.name} v{p.data.rule.version}</b></p>
            <p className="tabular-nums">Commission {money(p.data.commission)} · transaction fee {money(p.data.transactionFee)} · seller receives <b>{money(p.data.net)}</b></p>
            <ul className="mt-1 list-disc pl-5 text-xs text-muted-foreground">{p.data.explanation.map((e) => <li key={e}>{e}</li>)}</ul>
          </div>
        )}
      </CardContent>
    </Card>
  )
}

function Rules() {
  const { params, setParams } = useListParams({ status: "active", sort: "scope" })
  const list = commissionRules.useList(params)
  return (
    <>
      <DataToolbar params={params} setParams={setParams} searchPlaceholder="Rule, seller or category…" filters={[
        { key: "scope", label: "Scope", options: opts(["global", "category", "seller", "plan"]) },
        { key: "status", label: "Status", options: opts(["scheduled", "active", "superseded", "inactive"]) },
      ]} />
      <DataTable query={list} params={params} setParams={setParams} columns={[
        { key: "n", header: "Rule", cell: (r) => <div><p className="font-medium">{r.name} <span className="text-xs font-normal text-muted-foreground">v{r.version}</span></p><p className="text-xs text-muted-foreground">{humanize(r.scope)}{r.scopeRef ? ` · ${r.scopeRef.name}` : ""} · priority {r.priority}</p></div> },
        { key: "v", header: "Commission", cell: (r) => <span className="tabular-nums">{r.type === "percentage" ? `${r.value}%` : money(r.value)}{(r.minFee !== undefined || r.maxFee !== undefined) && <span className="block text-xs text-muted-foreground">min {money(r.minFee)} · max {money(r.maxFee)}</span>}</span> },
        { key: "t", header: "Transaction fee", hideOnMobile: true, cell: (r) => [r.transactionFee?.percentage !== undefined && `${r.transactionFee.percentage}%`, r.transactionFee?.fixed !== undefined && money(r.transactionFee.fixed)].filter(Boolean).join(" + ") || "—" },
        { key: "e", header: "Effective", cell: (r) => `${date(r.effectiveFrom)} → ${r.effectiveTo ? date(r.effectiveTo) : "open"}` },
        { key: "c", header: "Created", hideOnMobile: true, cell: (r) => `${r.createdBy.name}` },
        { key: "s", header: "Status", cell: (r) => <StatusBadge status={r.status === "superseded" ? "closed" : r.status} label={humanize(r.status)} /> },
        { key: "x", header: <span className="sr-only">Version</span>, align: "right", cell: (r) => r.status === "active" && <Can permission={PERMISSIONS.commissionsManage}><CommissionRuleDialog rule={r} trigger={<Button size="sm" variant="outline"><GitBranch /> New version</Button>} /></Can> },
      ]} empty={{ title: "No commission rules" }} />
    </>
  )
}

export default function CommissionsPage() {
  return (
    <div className="space-y-6">
      <PageHeader title="Commission rules" description="Versioned rules. Every ledger entry records the exact rule version applied." className="mb-0" actions={<Can permission={PERMISSIONS.commissionsManage}><CommissionRuleDialog trigger={<Button><Plus /> New rule</Button>} /></Can>} />
      <Preview />
      <Suspense><Rules /></Suspense>
    </div>
  )
}
