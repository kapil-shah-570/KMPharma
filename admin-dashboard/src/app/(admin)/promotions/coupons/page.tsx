"use client"

import { Suspense, useState } from "react"
import { Loader2, Plus } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { ConfirmDialog } from "@/components/common/confirm-dialog"
import { Can } from "@/components/common/can"
import { DataTable } from "@/components/data-table/data-table"
import { DataToolbar, opts } from "@/components/data-table/toolbar"
import { coupons } from "@/features/admin/growth"
import { useListParams } from "@/hooks/use-list-params"
import { date, money, num } from "@/lib/format"
import { PERMISSIONS } from "@/lib/permissions"
import type { Coupon } from "@/types/domain"

function NewCoupon() {
  const [open, setOpen] = useState(false)
  const [v, setV] = useState<Omit<Coupon, "id" | "usedCount" | "status">>({ code: "", description: "", type: "percentage", value: 5, fundedBy: "platform", startsAt: "", endsAt: "" })
  const create = coupons.useCreate({ success: "Coupon created", onSuccess: () => setOpen(false) })
  const n = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement>) => setV({ ...v, [k]: e.target.value === "" ? undefined : Number(e.target.value) })
  const valid = /^[A-Z0-9_-]{4,20}$/.test(v.code) && v.value > 0 && (v.type !== "percentage" || v.value <= 100) && v.startsAt && v.endsAt > v.startsAt
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button><Plus /> New coupon</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Coupon</DialogTitle></DialogHeader>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1"><Label htmlFor="cc">Code</Label><Input id="cc" value={v.code} onChange={(e) => setV({ ...v, code: e.target.value.toUpperCase() })} /></div>
          <div className="space-y-1"><Label>Funded by</Label><Select value={v.fundedBy} onValueChange={(f) => setV({ ...v, fundedBy: f as Coupon["fundedBy"] })}><SelectTrigger className="w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="platform">Platform</SelectItem><SelectItem value="seller">Seller (opt-in)</SelectItem></SelectContent></Select></div>
          <div className="space-y-1"><Label>Type</Label><Select value={v.type} onValueChange={(t) => setV({ ...v, type: t as Coupon["type"] })}><SelectTrigger className="w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="percentage">Percentage</SelectItem><SelectItem value="fixed">Fixed amount</SelectItem></SelectContent></Select></div>
          <div className="space-y-1"><Label htmlFor="cv">Value</Label><Input id="cv" type="number" min={0} value={v.value} onChange={n("value")} /></div>
          <div className="space-y-1"><Label htmlFor="cm">Max discount</Label><Input id="cm" type="number" min={0} value={v.maxDiscount ?? ""} onChange={n("maxDiscount")} /></div>
          <div className="space-y-1"><Label htmlFor="co">Min order value</Label><Input id="co" type="number" min={0} value={v.minOrderValue ?? ""} onChange={n("minOrderValue")} /></div>
          <div className="space-y-1"><Label htmlFor="cu">Total usage limit</Label><Input id="cu" type="number" min={1} value={v.usageLimit ?? ""} onChange={n("usageLimit")} /></div>
          <div className="space-y-1"><Label htmlFor="cb">Per-buyer limit</Label><Input id="cb" type="number" min={1} value={v.perBuyerLimit ?? ""} onChange={n("perBuyerLimit")} /></div>
          <div className="space-y-1"><Label htmlFor="cs">Starts</Label><Input id="cs" type="date" value={v.startsAt} onChange={(e) => setV({ ...v, startsAt: e.target.value })} /></div>
          <div className="space-y-1"><Label htmlFor="ce">Ends</Label><Input id="ce" type="date" value={v.endsAt} onChange={(e) => setV({ ...v, endsAt: e.target.value })} /></div>
          <p className="text-xs text-muted-foreground sm:col-span-2">Coupons never apply to controlled/narcotic items or below regulated minimum prices; the checkout engine enforces this.</p>
        </div>
        <DialogFooter><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button disabled={!valid || create.isPending} onClick={() => create.mutate(v)}>{create.isPending && <Loader2 className="animate-spin" />} Create</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function Coupons() {
  const { params, setParams } = useListParams({ sort: "-startsAt" })
  const list = coupons.useList(params)
  const disable = coupons.useAction<{ reason: string }>("disable", { success: "Coupon disabled" })
  return (
    <>
      <DataToolbar params={params} setParams={setParams} searchPlaceholder="Code…" filters={[{ key: "status", label: "Status", options: opts(["active", "scheduled", "expired", "disabled"]) }]} />
      <DataTable query={list} params={params} setParams={setParams} columns={[
        { key: "c", header: "Code", cell: (c) => <span className="font-mono font-medium">{c.code}</span> },
        { key: "v", header: "Discount", cell: (c) => (c.type === "percentage" ? `${c.value}%` : money(c.value)) + (c.maxDiscount ? ` (max ${money(c.maxDiscount)})` : "") },
        { key: "f", header: "Funded by", hideOnMobile: true, cell: (c) => c.fundedBy },
        { key: "u", header: "Used", align: "right", cell: (c) => `${num(c.usedCount)}${c.usageLimit ? ` / ${num(c.usageLimit)}` : ""}` },
        { key: "d", header: "Validity", hideOnMobile: true, cell: (c) => `${date(c.startsAt)} – ${date(c.endsAt)}` },
        { key: "s", header: "Status", cell: (c) => <StatusBadge status={c.status === "disabled" ? "inactive" : c.status} label={c.status} /> },
        { key: "x", header: <span className="sr-only">Disable</span>, align: "right", cell: (c) => ["active", "scheduled"].includes(c.status) && <Can permission={PERMISSIONS.promotionsManage}><ConfirmDialog title={`Disable ${c.code}?`} destructive confirmLabel="Disable" reasonLabel="Reason" onConfirm={(r) => disable.mutateAsync({ id: c.id, body: { reason: r! } })} trigger={<Button size="sm" variant="ghost">Disable</Button>} /></Can> },
      ]} empty={{ title: "No coupons" }} />
    </>
  )
}

export default function CouponsPage() { return <><PageHeader title="Coupons" actions={<Can permission={PERMISSIONS.promotionsManage}><NewCoupon /></Can>} /><Suspense><Coupons /></Suspense></> }
