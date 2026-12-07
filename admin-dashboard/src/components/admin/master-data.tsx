"use client"

import { useState } from "react"
import { Loader2, Pencil, Plus } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { StatusBadge } from "@/components/common/status-badge"
import { Can } from "@/components/common/can"
import { DataTable } from "@/components/data-table/data-table"
import { DataToolbar } from "@/components/data-table/toolbar"
import { masterResource, MASTER_KINDS, type MasterKind } from "@/features/admin/catalog"
import { useListParams } from "@/hooks/use-list-params"
import { num } from "@/lib/format"
import { PERMISSIONS } from "@/lib/permissions"
import type { MasterItem } from "@/types/domain"

const EXTRA: Partial<Record<MasterKind, { key: string; label: string }[]>> = {
  generics: [{ key: "therapeuticClass", label: "Therapeutic class" }, { key: "atcCode", label: "ATC code" }],
  brands: [{ key: "owner", label: "Brand owner" }],
  strengths: [{ key: "unit", label: "Unit (mg, IU, %, ml…)" }],
  attributes: [{ key: "dataType", label: "Data type (text, number, boolean, list)" }, { key: "options", label: "Options (comma separated)" }],
}

function ItemDialog({ kind, item }: { kind: MasterKind; item?: MasterItem }) {
  const r = masterResource(kind)
  const [open, setOpen] = useState(false)
  const [v, setV] = useState<Record<string, unknown>>(item ?? { name: "", code: "", description: "", active: true })
  const create = r.useCreate({ success: "Created", onSuccess: () => setOpen(false) })
  const update = r.useUpdate({ success: "Updated", onSuccess: () => setOpen(false) })
  const set = (k: string, val: unknown) => setV((x) => ({ ...x, [k]: val }))
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (o) setV(item ?? { name: "", code: "", description: "", active: true }) }}>
      <DialogTrigger asChild>{item ? <Button variant="ghost" size="icon" aria-label={`Edit ${item.name}`}><Pencil /></Button> : <Button size="sm"><Plus /> Add</Button>}</DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>{item ? "Edit" : "Add"} {MASTER_KINDS[kind].label.toLowerCase().replace(/s$/, "")}</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1"><Label htmlFor="mn">Name</Label><Input id="mn" value={String(v.name ?? "")} onChange={(e) => set("name", e.target.value)} /></div>
            <div className="space-y-1"><Label htmlFor="mc">Code</Label><Input id="mc" value={String(v.code ?? "")} onChange={(e) => set("code", e.target.value)} /></div>
            {EXTRA[kind]?.map((f) => <div key={f.key} className="space-y-1"><Label htmlFor={f.key}>{f.label}</Label><Input id={f.key} value={String(v[f.key] ?? "")} onChange={(e) => set(f.key, e.target.value)} /></div>)}
          </div>
          <div className="space-y-1"><Label htmlFor="md">Description</Label><Textarea id="md" rows={2} value={String(v.description ?? "")} onChange={(e) => set("description", e.target.value)} /></div>
          <label className="flex items-center gap-2 text-sm"><Switch checked={!!v.active} onCheckedChange={(c) => set("active", c)} /> Active</label>
        </div>
        <DialogFooter><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button disabled={String(v.name ?? "").trim().length < 1 || create.isPending || update.isPending} onClick={() => (item ? update.mutate({ id: item.id, body: v }) : create.mutate(v))}>{(create.isPending || update.isPending) && <Loader2 className="animate-spin" />} Save</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function MasterDataTab({ kind }: { kind: MasterKind }) {
  const { params, setParams } = useListParams({ sort: "name" })
  const r = masterResource(kind)
  const list = r.useList({ ...params, tab: undefined })
  const extras = EXTRA[kind] ?? []
  return (
    <>
      <DataToolbar params={params} setParams={setParams} searchPlaceholder={`Search ${MASTER_KINDS[kind].label.toLowerCase()}…`} filters={[{ key: "active", label: "Status", options: [{ value: "true", label: "Active" }, { value: "false", label: "Inactive" }] }]}>
        <Can permission={PERMISSIONS.catalogManage}><ItemDialog kind={kind} /></Can>
      </DataToolbar>
      <DataTable query={list} params={params} setParams={setParams} columns={[
        { key: "n", header: "Name", sort: "name", cell: (i) => <div><p className="font-medium">{i.name}</p>{i.description && <p className="line-clamp-1 text-xs text-muted-foreground">{i.description}</p>}</div> },
        { key: "c", header: "Code", cell: (i) => <span className="font-mono text-xs">{i.code ?? "—"}</span> },
        ...extras.map((f) => ({ key: f.key, header: f.label.split(" (")[0], hideOnMobile: true, cell: (i: MasterItem) => String(i[f.key] ?? "—") })),
        { key: "u", header: "Used by", align: "right" as const, hideOnMobile: true, cell: (i) => num(i.productCount as number | undefined) },
        { key: "s", header: "Status", cell: (i) => <StatusBadge status={i.active ? "active" : "inactive"} /> },
        { key: "e", header: <span className="sr-only">Edit</span>, align: "right" as const, cell: (i) => <Can permission={PERMISSIONS.catalogManage}><ItemDialog kind={kind} item={i} /></Can> },
      ]} empty={{ title: "Nothing here yet" }} />
    </>
  )
}
