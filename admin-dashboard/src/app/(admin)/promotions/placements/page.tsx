"use client"

import { Suspense, useState } from "react"
import { Loader2, Plus, ShieldAlert } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { ConfirmDialog } from "@/components/common/confirm-dialog"
import { Can } from "@/components/common/can"
import { DataTable } from "@/components/data-table/data-table"
import { DataToolbar, opts } from "@/components/data-table/toolbar"
import { AsyncCombobox } from "@/components/shared/async-combobox"
import { placements } from "@/features/admin/growth"
import { useListParams } from "@/hooks/use-list-params"
import { date, humanize, num, pct } from "@/lib/format"
import { PERMISSIONS } from "@/lib/permissions"
import type { Placement } from "@/types/domain"

function NewPlacement() {
  const [open, setOpen] = useState(false)
  const [kind, setKind] = useState<Placement["kind"]>("featured_product")
  const [targetId, setTarget] = useState("")
  const [slot, setSlot] = useState<Placement["slot"]>("home_featured")
  const [position, setPos] = useState(1)
  const [s, setS] = useState("")
  const [e, setE] = useState("")
  const create = placements.useCreate({ success: "Placement scheduled", onSuccess: () => setOpen(false) })
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button><Plus /> New placement</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Featured placement</DialogTitle><DialogDescription className="flex gap-1"><ShieldAlert className="mt-0.5 size-4 shrink-0" /> Only active, registration-verified, non-restricted products from verified sellers can be featured. Buyers still only see items they&apos;re eligible to purchase.</DialogDescription></DialogHeader>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1"><Label>Type</Label><Select value={kind} onValueChange={(v) => { setKind(v as Placement["kind"]); setTarget("") }}><SelectTrigger className="w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="featured_product">Featured product</SelectItem><SelectItem value="featured_supplier">Featured supplier</SelectItem></SelectContent></Select></div>
          <div className="space-y-1"><Label>Slot</Label><Select value={slot} onValueChange={(v) => setSlot(v as Placement["slot"])}><SelectTrigger className="w-full"><SelectValue /></SelectTrigger><SelectContent>{["home_hero", "home_featured", "category_top", "search_top"].map((x) => <SelectItem key={x} value={x}>{humanize(x)}</SelectItem>)}</SelectContent></Select></div>
          <div className="space-y-1 sm:col-span-2"><Label>{kind === "featured_product" ? "Product" : "Supplier"}</Label>
            {kind === "featured_product"
              ? <AsyncCombobox<{ id: string; name: string; company: { name: string } }> key="p" endpoint="/admin/products" extraParams={{ status: "active", restricted: false, promotable: true }} value={targetId} onChange={setTarget} toOption={(p) => ({ value: p.id, label: p.name, hint: p.company.name })} />
              : <AsyncCombobox<{ id: string; legalName: string }> key="s" endpoint="/admin/companies" extraParams={{ status: "verified" }} value={targetId} onChange={setTarget} toOption={(c) => ({ value: c.id, label: c.legalName })} />}
          </div>
          <div className="space-y-1"><Label htmlFor="ps">Position</Label><Input id="ps" type="number" min={1} value={position} onChange={(x) => setPos(Number(x.target.value))} /></div>
          <div />
          <div className="space-y-1"><Label htmlFor="sa">Starts</Label><Input id="sa" type="date" value={s} onChange={(x) => setS(x.target.value)} /></div>
          <div className="space-y-1"><Label htmlFor="ea">Ends</Label><Input id="ea" type="date" value={e} onChange={(x) => setE(x.target.value)} /></div>
        </div>
        <DialogFooter><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button disabled={!targetId || !s || !e || e <= s || create.isPending} onClick={() => create.mutate({ kind, targetId, slot, position, startsAt: s, endsAt: e })}>{create.isPending && <Loader2 className="animate-spin" />} Schedule</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function Placements() {
  const { params, setParams } = useListParams({ sort: "slot" })
  const list = placements.useList(params)
  const end = placements.useAction<{ reason: string }>("end", { success: "Placement ended" })
  return (
    <>
      <DataToolbar params={params} setParams={setParams} searchPlaceholder="Product or supplier…" filters={[{ key: "kind", label: "Type", options: opts(["featured_product", "featured_supplier"]) }, { key: "slot", label: "Slot", options: opts(["home_hero", "home_featured", "category_top", "search_top"]) }, { key: "status", label: "Status", options: opts(["scheduled", "active", "ended", "blocked"]) }]} />
      <DataTable query={list} params={params} setParams={setParams} columns={[
        { key: "t", header: "Target", cell: (p) => <div><p className="font-medium">{p.target.name}</p><p className="text-xs text-muted-foreground">{humanize(p.kind)}</p></div> },
        { key: "sl", header: "Slot", cell: (p) => `${humanize(p.slot)} #${p.position}` },
        { key: "d", header: "Schedule", hideOnMobile: true, cell: (p) => `${date(p.startsAt)} – ${date(p.endsAt)}` },
        { key: "pf", header: "Performance", hideOnMobile: true, cell: (p) => <span className="text-xs tabular-nums">{num(p.impressions)} views · {num(p.clicks)} clicks · CTR {pct(p.impressions ? (p.clicks / p.impressions) * 100 : 0)}</span> },
        { key: "s", header: "Status", cell: (p) => <div><StatusBadge status={p.status === "blocked" ? "rejected" : p.status} label={humanize(p.status)} />{p.blockedReason && <p className="mt-0.5 max-w-48 text-xs text-destructive">{p.blockedReason}</p>}</div> },
        { key: "x", header: <span className="sr-only">End</span>, align: "right", cell: (p) => ["scheduled", "active"].includes(p.status) && <Can permission={PERMISSIONS.promotionsManage}><ConfirmDialog title="End placement?" confirmLabel="End" reasonLabel="Reason" onConfirm={(r) => end.mutateAsync({ id: p.id, body: { reason: r! } })} trigger={<Button size="sm" variant="ghost">End</Button>} /></Can> },
      ]} empty={{ title: "No placements" }} />
    </>
  )
}

export default function PlacementsPage() { return <><PageHeader title="Featured placements" description="Featured suppliers and products. Placements are automatically blocked if the target becomes ineligible." actions={<Can permission={PERMISSIONS.promotionsManage}><NewPlacement /></Can>} /><Suspense><Placements /></Suspense></> }
