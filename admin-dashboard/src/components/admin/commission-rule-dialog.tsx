"use client"

import { useState } from "react"
import { format } from "date-fns"
import { Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { AsyncCombobox } from "@/components/shared/async-combobox"
import { commissionRules } from "@/features/admin/finance"
import type { CommissionRule } from "@/types/domain"

const SCOPE_ENDPOINT: Record<string, string> = { category: "/admin/catalog/categories", seller: "/admin/companies", plan: "/admin/subscriptions/plans" }

/** New rules and new versions only; existing versions are immutable and remain applied to past transactions. */
export function CommissionRuleDialog({ rule, trigger }: { rule?: CommissionRule; trigger: React.ReactNode }) {
  const [open, setOpen] = useState(false)
  const init = { name: rule?.name ?? "", scope: rule?.scope ?? "global", scopeRefId: rule?.scopeRef?.id ?? "", type: rule?.type ?? "percentage", value: rule?.value ?? 5, minFee: rule?.minFee, maxFee: rule?.maxFee, txPct: rule?.transactionFee?.percentage, txFixed: rule?.transactionFee?.fixed, priority: rule?.priority ?? 10, effectiveFrom: format(new Date(), "yyyy-MM-dd"), effectiveTo: "", reason: "" }
  const [v, setV] = useState(init)
  const create = commissionRules.useCreate({ success: "Commission rule created", onSuccess: () => setOpen(false) })
  const version = commissionRules.useAction<Record<string, unknown>>("versions", { success: "New version scheduled", onSuccess: () => setOpen(false) })
  const set = (p: Partial<typeof v>) => setV((x) => ({ ...x, ...p }))
  const body = { name: v.name, scope: v.scope as CommissionRule["scope"], scopeRefId: v.scope === "global" ? undefined : v.scopeRefId, type: v.type as CommissionRule["type"], value: v.value, minFee: v.minFee, maxFee: v.maxFee, transactionFee: { percentage: v.txPct, fixed: v.txFixed }, priority: v.priority, effectiveFrom: v.effectiveFrom, effectiveTo: v.effectiveTo || undefined, reason: v.reason }
  const valid = v.name.trim() && v.value >= 0 && (v.type !== "percentage" || v.value <= 100) && (v.scope === "global" || v.scopeRefId) && v.reason.trim().length >= 10
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (o) setV(init) }}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader><DialogTitle>{rule ? `New version of ${rule.name} (v${rule.version + 1})` : "New commission rule"}</DialogTitle><DialogDescription>Applies to transactions placed on or after the effective date. The most specific scope wins (seller → category → plan → global); ties break on priority.</DialogDescription></DialogHeader>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1 sm:col-span-2"><Label htmlFor="cn">Name</Label><Input id="cn" value={v.name} disabled={!!rule} onChange={(e) => set({ name: e.target.value })} /></div>
          <div className="space-y-1"><Label>Scope</Label><Select value={v.scope} disabled={!!rule} onValueChange={(s) => set({ scope: s as CommissionRule["scope"], scopeRefId: "" })}><SelectTrigger className="w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="global">Global default</SelectItem><SelectItem value="category">Product category</SelectItem><SelectItem value="seller">Specific seller</SelectItem><SelectItem value="plan">Subscription plan</SelectItem></SelectContent></Select></div>
          {v.scope !== "global" && <div className="space-y-1"><Label>Applies to</Label><AsyncCombobox<{ id: string; name?: string; legalName?: string }> key={v.scope} endpoint={SCOPE_ENDPOINT[v.scope]} value={v.scopeRefId} valueLabel={rule?.scopeRef?.name} disabled={!!rule} onChange={(id) => set({ scopeRefId: id })} toOption={(r) => ({ value: r.id, label: r.name ?? r.legalName ?? r.id })} /></div>}
          <div className="space-y-1"><Label>Type</Label><Select value={v.type} onValueChange={(t) => set({ type: t as CommissionRule["type"] })}><SelectTrigger className="w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="percentage">Percentage of order value</SelectItem><SelectItem value="fixed">Fixed per order line</SelectItem></SelectContent></Select></div>
          <div className="space-y-1"><Label htmlFor="cv">{v.type === "percentage" ? "Rate (%)" : "Amount"}</Label><Input id="cv" type="number" step="0.01" min={0} value={v.value} onChange={(e) => set({ value: Number(e.target.value) })} /></div>
          <div className="space-y-1"><Label htmlFor="mi">Minimum fee</Label><Input id="mi" type="number" min={0} value={v.minFee ?? ""} onChange={(e) => set({ minFee: e.target.value === "" ? undefined : Number(e.target.value) })} /></div>
          <div className="space-y-1"><Label htmlFor="ma">Maximum fee</Label><Input id="ma" type="number" min={0} value={v.maxFee ?? ""} onChange={(e) => set({ maxFee: e.target.value === "" ? undefined : Number(e.target.value) })} /></div>
          <div className="space-y-1"><Label htmlFor="tp">Transaction fee (%)</Label><Input id="tp" type="number" step="0.01" min={0} value={v.txPct ?? ""} onChange={(e) => set({ txPct: e.target.value === "" ? undefined : Number(e.target.value) })} /></div>
          <div className="space-y-1"><Label htmlFor="tf">Transaction fee (fixed)</Label><Input id="tf" type="number" min={0} value={v.txFixed ?? ""} onChange={(e) => set({ txFixed: e.target.value === "" ? undefined : Number(e.target.value) })} /></div>
          <div className="space-y-1"><Label htmlFor="pr">Priority</Label><Input id="pr" type="number" value={v.priority} onChange={(e) => set({ priority: Number(e.target.value) })} /></div>
          <div className="space-y-1"><Label htmlFor="ef">Effective from</Label><Input id="ef" type="date" min={format(new Date(), "yyyy-MM-dd")} value={v.effectiveFrom} onChange={(e) => set({ effectiveFrom: e.target.value })} /></div>
          <div className="space-y-1"><Label htmlFor="et">Effective to (optional)</Label><Input id="et" type="date" value={v.effectiveTo} onChange={(e) => set({ effectiveTo: e.target.value })} /></div>
          <div className="space-y-1 sm:col-span-2"><Label htmlFor="rz">Reason / approval reference</Label><Textarea id="rz" rows={2} value={v.reason} onChange={(e) => set({ reason: e.target.value })} /></div>
        </div>
        <DialogFooter><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button disabled={!valid || create.isPending || version.isPending} onClick={() => (rule ? version.mutate({ id: rule.id, body }) : create.mutate(body))}>{(create.isPending || version.isPending) && <Loader2 className="animate-spin" />} {rule ? "Schedule version" : "Create rule"}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
