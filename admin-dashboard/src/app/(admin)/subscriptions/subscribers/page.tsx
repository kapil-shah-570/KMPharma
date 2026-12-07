"use client"

import { Suspense, useState } from "react"
import Link from "next/link"
import { Loader2, MoreHorizontal } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { ConfirmDialog } from "@/components/common/confirm-dialog"
import { Can } from "@/components/common/can"
import { DataTable } from "@/components/data-table/data-table"
import { DataToolbar, opts } from "@/components/data-table/toolbar"
import { plans, subscriptions } from "@/features/admin/finance"
import { useListParams } from "@/hooks/use-list-params"
import { date, money } from "@/lib/format"
import { PERMISSIONS } from "@/lib/permissions"
import type { Subscription } from "@/types/domain"

function ChangePlan({ s, onClose }: { s?: Subscription; onClose: () => void }) {
  const pl = plans.useList({ active: true, limit: 50 })
  const [planId, setPlan] = useState("")
  const [when, setWhen] = useState("renewal")
  const [reason, setReason] = useState("")
  const change = subscriptions.useAction<{ planId: string; effective: string; reason: string }>("change-plan", { success: "Plan change scheduled", onSuccess: onClose })
  return (
    <Dialog open={!!s} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>Change plan — {s?.company.name}</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <Select value={planId} onValueChange={setPlan}><SelectTrigger className="w-full"><SelectValue placeholder="Select plan" /></SelectTrigger><SelectContent>{pl.data?.items.filter((p) => p.id !== s?.plan.id).map((p) => <SelectItem key={p.id} value={p.id}>{p.name} · {money(p.priceMonthly)}/mo</SelectItem>)}</SelectContent></Select>
          <Select value={when} onValueChange={setWhen}><SelectTrigger className="w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="renewal">At next renewal</SelectItem><SelectItem value="immediate">Immediately (prorated)</SelectItem></SelectContent></Select>
          <Label htmlFor="cr">Reason</Label><Textarea id="cr" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
        </div>
        <DialogFooter><Button variant="outline" onClick={onClose}>Cancel</Button><Button disabled={!planId || reason.length < 5 || change.isPending} onClick={() => s && change.mutate({ id: s.id, body: { planId, effective: when, reason } })}>{change.isPending && <Loader2 className="animate-spin" />} Change plan</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function Subscribers() {
  const { params, setParams } = useListParams({ sort: "currentPeriodEnd" })
  const list = subscriptions.useList(params)
  const pl = plans.useList({ limit: 50 })
  const renew = subscriptions.useAction("renew", { success: "Renewal invoice issued" })
  const cancel = subscriptions.useAction<{ reason: string }>("cancel", { success: "Subscription will cancel at period end" })
  const [changing, setChanging] = useState<Subscription>()
  return (
    <>
      <DataToolbar params={params} setParams={setParams} searchPlaceholder="Company…" filters={[
        { key: "status", label: "Status", options: opts(["trialing", "active", "past_due", "cancelled", "expired"]) },
        { key: "planId", label: "Plan", options: (pl.data?.items ?? []).map((p) => ({ value: p.id, label: p.name })) },
        { key: "renewingWithin", label: "Renewal", options: [{ value: "7", label: "Within 7 days" }, { value: "30", label: "Within 30 days" }] },
      ]} />
      <DataTable query={list} params={params} setParams={setParams} columns={[
        { key: "c", header: "Company", cell: (s) => <Link href={`/companies/${s.company.id}`} className="font-medium hover:underline">{s.company.name}</Link> },
        { key: "p", header: "Plan", cell: (s) => `${s.plan.name} · ${s.billingCycle}` },
        { key: "a", header: "Amount", align: "right", cell: (s) => money(s.amount) },
        { key: "e", header: "Period ends", sort: "currentPeriodEnd", cell: (s) => `${date(s.currentPeriodEnd)}${s.autoRenew ? " · auto-renew" : ""}` },
        { key: "s", header: "Status", cell: (s) => <StatusBadge status={s.status === "past_due" ? "overdue" : s.status} label={s.status.replace("_", " ")} /> },
        { key: "x", header: <span className="sr-only">Actions</span>, align: "right", cell: (s) => (
          <Can permission={PERMISSIONS.subscriptionsManage}>
            <DropdownMenu>
              <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" aria-label="Actions"><MoreHorizontal /></Button></DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => setChanging(s)}>Change plan</DropdownMenuItem>
                {["expired", "past_due"].includes(s.status) && <DropdownMenuItem onClick={() => renew.mutate({ id: s.id })}>Issue renewal invoice</DropdownMenuItem>}
                {s.status === "active" && <ConfirmDialog title="Cancel subscription?" description="Feature restrictions of the free plan apply after the current period." destructive confirmLabel="Cancel" reasonLabel="Reason" onConfirm={(r) => cancel.mutateAsync({ id: s.id, body: { reason: r! } })} trigger={<DropdownMenuItem variant="destructive" onSelect={(e) => e.preventDefault()}>Cancel at period end</DropdownMenuItem>} />}
              </DropdownMenuContent>
            </DropdownMenu>
          </Can>
        ) },
      ]} empty={{ title: "No subscriptions" }} />
      <ChangePlan s={changing} onClose={() => setChanging(undefined)} />
    </>
  )
}

export default function SubscribersPage() { return <><PageHeader title="Subscribers" description="Renewals, expirations and plan changes." /><Suspense><Subscribers /></Suspense></> }
