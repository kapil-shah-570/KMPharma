"use client"

import { Suspense, useState } from "react"
import { Loader2, Pencil, Plus } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { Can } from "@/components/common/can"
import { DataTable } from "@/components/data-table/data-table"
import { DataToolbar, opts } from "@/components/data-table/toolbar"
import { partners } from "@/features/admin/logistics"
import { useListParams } from "@/hooks/use-list-params"
import { humanize, num, pct } from "@/lib/format"
import { PERMISSIONS } from "@/lib/permissions"
import type { LogisticsPartner } from "@/types/domain"

function PartnerDialog({ p }: { p?: LogisticsPartner }) {
  const [open, setOpen] = useState(false)
  const init = { name: p?.name ?? "", type: p?.type ?? "courier", phone: p?.phone ?? "", email: p?.email ?? "", coldChainCapable: p?.coldChainCapable ?? false, coverage: p?.coverage.join(", ") ?? "", status: p?.status ?? "active" }
  const [v, setV] = useState(init)
  const create = partners.useCreate({ success: "Partner added", onSuccess: () => setOpen(false) })
  const update = partners.useUpdate({ success: "Partner updated", onSuccess: () => setOpen(false) })
  const body = { ...v, coverage: v.coverage.split(",").map((x) => x.trim()).filter(Boolean) } as Partial<LogisticsPartner>
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (o) setV(init) }}>
      <DialogTrigger asChild>{p ? <Button variant="ghost" size="icon" aria-label={`Edit ${p.name}`}><Pencil /></Button> : <Button><Plus /> Add partner</Button>}</DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>{p ? "Edit partner" : "Logistics partner"}</DialogTitle></DialogHeader>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1"><Label htmlFor="pn">Name</Label><Input id="pn" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></div>
          <div className="space-y-1"><Label>Type</Label><Select value={v.type} onValueChange={(t) => setV({ ...v, type: t as LogisticsPartner["type"] })}><SelectTrigger className="w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="logistics">Logistics / 3PL</SelectItem><SelectItem value="courier">Courier</SelectItem><SelectItem value="last_mile">Last-mile delivery</SelectItem></SelectContent></Select></div>
          <div className="space-y-1"><Label htmlFor="pp">Phone</Label><Input id="pp" value={v.phone} onChange={(e) => setV({ ...v, phone: e.target.value })} /></div>
          <div className="space-y-1"><Label htmlFor="pe">Email</Label><Input id="pe" value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} /></div>
          <div className="space-y-1 sm:col-span-2"><Label htmlFor="pc">Coverage (provinces/districts, comma separated)</Label><Input id="pc" value={v.coverage} onChange={(e) => setV({ ...v, coverage: e.target.value })} /></div>
          <label className="flex items-center gap-2 text-sm"><Switch checked={v.coldChainCapable} onCheckedChange={(c) => setV({ ...v, coldChainCapable: c })} /> Cold-chain certified</label>
          <div className="space-y-1"><Label>Status</Label><Select value={v.status} onValueChange={(s) => setV({ ...v, status: s as LogisticsPartner["status"] })}><SelectTrigger className="w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="active">Active</SelectItem><SelectItem value="inactive">Inactive</SelectItem><SelectItem value="suspended">Suspended</SelectItem></SelectContent></Select></div>
        </div>
        <DialogFooter><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button disabled={!v.name || !v.phone || create.isPending || update.isPending} onClick={() => (p ? update.mutate({ id: p.id, body }) : create.mutate(body))}>{(create.isPending || update.isPending) && <Loader2 className="animate-spin" />} Save</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function Partners() {
  const { params, setParams } = useListParams({ sort: "name" })
  const list = partners.useList(params)
  return (
    <>
      <DataToolbar params={params} setParams={setParams} searchPlaceholder="Partner…" filters={[{ key: "type", label: "Type", options: opts(["logistics", "courier", "last_mile"]) }, { key: "status", label: "Status", options: opts(["active", "inactive", "suspended"]) }]} />
      <DataTable query={list} params={params} setParams={setParams} columns={[
        { key: "n", header: "Partner", cell: (p) => <div><p className="font-medium">{p.name}</p><p className="text-xs text-muted-foreground">{humanize(p.type)} · {p.phone}</p></div> },
        { key: "c", header: "Coverage", hideOnMobile: true, cell: (p) => <span className="line-clamp-1 max-w-56 text-xs">{p.coverage.join(", ")}</span> },
        { key: "cc", header: "Cold chain", cell: (p) => (p.coldChainCapable ? <StatusBadge tone="info" label="Certified" /> : "—") },
        { key: "m", header: "Performance", hideOnMobile: true, cell: (p) => p.metrics ? <span className="text-xs tabular-nums">{num(p.metrics.shipments)} shipments · {pct(p.metrics.onTimeRate)} on time · {pct(p.metrics.excursionRate)} excursions</span> : "—" },
        { key: "s", header: "Status", cell: (p) => <StatusBadge status={p.status} /> },
        { key: "x", header: <span className="sr-only">Edit</span>, align: "right", cell: (p) => <Can permission={PERMISSIONS.logisticsManage}><PartnerDialog p={p} /></Can> },
      ]} empty={{ title: "No partners" }} />
    </>
  )
}

export default function PartnersPage() { return <><PageHeader title="Logistics & delivery partners" actions={<Can permission={PERMISSIONS.logisticsManage}><PartnerDialog /></Can>} /><Suspense><Partners /></Suspense></> }
