"use client"

import { useState } from "react"
import { Loader2, Pencil, Plus } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { Can } from "@/components/common/can"
import { EmptyState, ErrorState, PageSkeleton } from "@/components/common/states"
import { plans } from "@/features/admin/finance"
import { money, num } from "@/lib/format"
import { PERMISSIONS } from "@/lib/permissions"
import type { Plan } from "@/types/domain"

function PlanDialog({ plan }: { plan?: Plan }) {
  const [open, setOpen] = useState(false)
  const init: Omit<Plan, "id" | "subscriberCount" | "version"> = plan ?? { name: "", tier: "starter", priceMonthly: 0, priceYearly: 0, limits: { products: 100, employees: 5, warehouses: 1, featuredSlots: 0, apiAccess: false, rfqAccess: true, analytics: "basic" }, commissionDiscountPct: 0, active: true }
  const [v, setV] = useState(init)
  const create = plans.useCreate({ success: "Plan created", onSuccess: () => setOpen(false) })
  const update = plans.useUpdate({ success: "Plan updated (new version applies at each subscriber's next renewal)", onSuccess: () => setOpen(false) })
  const L = (k: keyof Plan["limits"], val: unknown) => setV((x) => ({ ...x, limits: { ...x.limits, [k]: val } }))
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (o) setV(init) }}>
      <DialogTrigger asChild>{plan ? <Button variant="ghost" size="icon" aria-label={`Edit ${plan.name}`}><Pencil /></Button> : <Button><Plus /> New plan</Button>}</DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader><DialogTitle>{plan ? `Edit ${plan.name}` : "New plan"}</DialogTitle><DialogDescription>Changes create a new plan version. Existing subscribers keep their current terms until renewal.</DialogDescription></DialogHeader>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1"><Label htmlFor="pn">Name</Label><Input id="pn" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></div>
          <div className="space-y-1"><Label>Tier</Label><Select value={v.tier} onValueChange={(t) => setV({ ...v, tier: t as Plan["tier"] })}><SelectTrigger className="w-full"><SelectValue /></SelectTrigger><SelectContent>{["free", "starter", "professional", "enterprise"].map((t) => <SelectItem key={t} value={t} className="capitalize">{t}</SelectItem>)}</SelectContent></Select></div>
          <div className="space-y-1"><Label htmlFor="pm">Price / month</Label><Input id="pm" type="number" min={0} value={v.priceMonthly} onChange={(e) => setV({ ...v, priceMonthly: Number(e.target.value) })} /></div>
          <div className="space-y-1"><Label htmlFor="py">Price / year</Label><Input id="py" type="number" min={0} value={v.priceYearly} onChange={(e) => setV({ ...v, priceYearly: Number(e.target.value) })} /></div>
          {([["products", "Product listings"], ["employees", "Employee seats"], ["warehouses", "Warehouses"], ["featuredSlots", "Featured slots / month"]] as const).map(([k, l]) => <div key={k} className="space-y-1"><Label htmlFor={k}>{l}</Label><Input id={k} type="number" min={0} placeholder="Unlimited" value={v.limits[k] ?? ""} onChange={(e) => L(k, e.target.value === "" ? undefined : Number(e.target.value))} /></div>)}
          <div className="space-y-1"><Label>Analytics</Label><Select value={v.limits.analytics} onValueChange={(a) => L("analytics", a)}><SelectTrigger className="w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="basic">Basic</SelectItem><SelectItem value="advanced">Advanced</SelectItem></SelectContent></Select></div>
          <div className="space-y-1"><Label htmlFor="cd">Commission discount (%)</Label><Input id="cd" type="number" min={0} max={100} value={v.commissionDiscountPct ?? 0} onChange={(e) => setV({ ...v, commissionDiscountPct: Number(e.target.value) })} /></div>
          <label className="flex items-center gap-2 text-sm"><Switch checked={v.limits.apiAccess} onCheckedChange={(c) => L("apiAccess", c)} /> API access</label>
          <label className="flex items-center gap-2 text-sm"><Switch checked={v.limits.rfqAccess} onCheckedChange={(c) => L("rfqAccess", c)} /> RFQ access</label>
          <label className="flex items-center gap-2 text-sm"><Switch checked={v.active} onCheckedChange={(c) => setV({ ...v, active: c })} /> Available for sign-up</label>
        </div>
        <DialogFooter><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button disabled={!v.name.trim() || create.isPending || update.isPending} onClick={() => (plan ? update.mutate({ id: plan.id, body: v }) : create.mutate(v))}>{(create.isPending || update.isPending) && <Loader2 className="animate-spin" />} Save</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export default function PlansPage() {
  const q = plans.useList({ limit: 50, sort: "priceMonthly" })
  return (
    <>
      <PageHeader title="Subscription plans" description="Seller plans, feature restrictions and pricing." actions={<Can permission={PERMISSIONS.subscriptionsManage}><PlanDialog /></Can>} />
      {q.isLoading ? <PageSkeleton rows={2} /> : q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data?.items.length ? <EmptyState title="No plans" /> : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
          {q.data.items.map((p) => (
            <Card key={p.id}>
              <CardHeader><CardTitle className="flex items-center gap-2">{p.name} {!p.active && <StatusBadge status="inactive" />}</CardTitle><CardAction><Can permission={PERMISSIONS.subscriptionsManage}><PlanDialog plan={p} /></Can></CardAction></CardHeader>
              <CardContent className="space-y-3 text-sm">
                <p className="text-2xl font-semibold tabular-nums">{p.priceMonthly ? money(p.priceMonthly) : "Free"}<span className="text-sm font-normal text-muted-foreground">{p.priceMonthly ? " / month" : ""}</span></p>
                <ul className="space-y-1 text-muted-foreground">
                  <li>{p.limits.products ?? "Unlimited"} products · {p.limits.employees ?? "Unlimited"} seats · {p.limits.warehouses ?? "Unlimited"} warehouses</li>
                  <li>{p.limits.featuredSlots ?? 0} featured slots · {p.limits.analytics} analytics</li>
                  <li>API {p.limits.apiAccess ? "✓" : "✗"} · RFQ {p.limits.rfqAccess ? "✓" : "✗"}{p.commissionDiscountPct ? ` · ${p.commissionDiscountPct}% commission discount` : ""}</li>
                </ul>
                <p className="text-xs text-muted-foreground">{num(p.subscriberCount)} subscribers · v{p.version}</p>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </>
  )
}
