"use client"

import { Suspense, useState } from "react"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { ChevronRight, Folder, FolderOpen, Loader2, Pencil, Plus } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { Can } from "@/components/common/can"
import { EmptyState, ErrorState, PageSkeleton } from "@/components/common/states"
import { MasterDataTab } from "@/components/admin/master-data"
import { categories, MASTER_KINDS, type MasterKind } from "@/features/admin/catalog"
import { humanize, num } from "@/lib/format"
import { PERMISSIONS } from "@/lib/permissions"
import { cn } from "@/lib/utils"
import type { Category } from "@/types/domain"

function CategoryDialog({ cat, parentId, all }: { cat?: Category; parentId?: string; all: Category[] }) {
  const [open, setOpen] = useState(false)
  const init = { name: cat?.name ?? "", slug: cat?.slug ?? "", parentId: cat?.parentId ?? parentId ?? "root", kind: cat?.kind ?? "medicine", position: cat?.position ?? 0, active: cat?.active ?? true }
  const [v, setV] = useState(init)
  const create = categories.useCreate({ success: "Category created", onSuccess: () => setOpen(false) })
  const update = categories.useUpdate({ success: "Category updated", onSuccess: () => setOpen(false) })
  const body = { ...v, parentId: v.parentId === "root" ? undefined : v.parentId, slug: v.slug || v.name.toLowerCase().replace(/[^a-z0-9]+/g, "-") }
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (o) setV(init) }}>
      <DialogTrigger asChild>{cat ? <Button variant="ghost" size="icon" className="size-7" aria-label={`Edit ${cat.name}`}><Pencil className="size-3.5" /></Button> : <Button size={parentId ? "icon" : "sm"} variant={parentId ? "ghost" : "default"} className={parentId ? "size-7" : ""} aria-label="Add category">{parentId ? <Plus className="size-3.5" /> : <><Plus /> Add category</>}</Button>}</DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>{cat ? "Edit category" : "New category"}</DialogTitle></DialogHeader>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1 sm:col-span-2"><Label htmlFor="cn">Name</Label><Input id="cn" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></div>
          <div className="space-y-1"><Label htmlFor="cs">Slug</Label><Input id="cs" value={v.slug} onChange={(e) => setV({ ...v, slug: e.target.value })} placeholder="auto" /></div>
          <div className="space-y-1"><Label htmlFor="cp">Position</Label><Input id="cp" type="number" value={v.position} onChange={(e) => setV({ ...v, position: Number(e.target.value) })} /></div>
          <div className="space-y-1"><Label>Type</Label><Select value={v.kind} onValueChange={(k) => setV({ ...v, kind: k as Category["kind"] })}><SelectTrigger className="w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="medicine">Medicine</SelectItem><SelectItem value="medical_equipment">Medical equipment</SelectItem><SelectItem value="healthcare_supply">Healthcare supply</SelectItem></SelectContent></Select></div>
          <div className="space-y-1"><Label>Parent</Label><Select value={v.parentId} onValueChange={(p) => setV({ ...v, parentId: p })}><SelectTrigger className="w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="root">— Top level —</SelectItem>{all.filter((c) => c.id !== cat?.id).map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent></Select></div>
          <label className="flex items-center gap-2 text-sm"><Switch checked={v.active} onCheckedChange={(a) => setV({ ...v, active: a })} /> Active</label>
        </div>
        <DialogFooter><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button disabled={!v.name.trim() || create.isPending || update.isPending} onClick={() => (cat ? update.mutate({ id: cat.id, body }) : create.mutate(body))}>{(create.isPending || update.isPending) && <Loader2 className="animate-spin" />} Save</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function Node({ c, all, depth }: { c: Category; all: Category[]; depth: number }) {
  const kids = all.filter((x) => x.parentId === c.id).sort((a, b) => a.position - b.position)
  const [open, setOpen] = useState(depth < 1)
  return (
    <li>
      <div className="group flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-muted/60" style={{ paddingLeft: depth * 20 + 8 }}>
        <button type="button" className={cn("flex size-5 items-center justify-center", !kids.length && "invisible")} onClick={() => setOpen(!open)} aria-label={open ? "Collapse" : "Expand"} aria-expanded={open}><ChevronRight className={cn("size-4 transition-transform", open && "rotate-90")} /></button>
        {open && kids.length ? <FolderOpen className="size-4 text-primary" /> : <Folder className="size-4 text-primary" />}
        <span className="flex-1 text-sm font-medium">{c.name} <span className="font-normal text-muted-foreground">({num(c.productCount)})</span></span>
        <span className="hidden text-xs text-muted-foreground sm:inline">{humanize(c.kind)}</span>
        {!c.active && <StatusBadge status="inactive" />}
        <Can permission={PERMISSIONS.catalogManage}><CategoryDialog parentId={c.id} all={all} /><CategoryDialog cat={c} all={all} /></Can>
      </div>
      {open && kids.length > 0 && <ul>{kids.map((k) => <Node key={k.id} c={k} all={all} depth={depth + 1} />)}</ul>}
    </li>
  )
}

function CategoryTree() {
  const [kind, setKind] = useState("all")
  const q = categories.useList({ limit: 1000, kind: kind === "all" ? undefined : kind })
  const all = q.data?.items ?? []
  const roots = all.filter((c) => !c.parentId || !all.some((p) => p.id === c.parentId)).sort((a, b) => a.position - b.position)
  return (
    <Card><CardContent className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Select value={kind} onValueChange={setKind}><SelectTrigger className="w-[220px]" aria-label="Category type"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">All types</SelectItem><SelectItem value="medicine">Medicine</SelectItem><SelectItem value="medical_equipment">Medical equipment</SelectItem><SelectItem value="healthcare_supply">Healthcare supplies</SelectItem></SelectContent></Select>
        <Can permission={PERMISSIONS.catalogManage}><CategoryDialog all={all} /></Can>
      </div>
      {q.isLoading ? <PageSkeleton rows={4} /> : q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !roots.length ? <EmptyState title="No categories" /> : <ul className="rounded-lg border p-1">{roots.map((r) => <Node key={r.id} c={r} all={all} depth={0} />)}</ul>}
    </CardContent></Card>
  )
}

function Catalog() {
  const sp = useSearchParams()
  const router = useRouter()
  const pathname = usePathname()
  const tab = sp.get("tab") ?? "categories"
  return (
    <Tabs value={tab} onValueChange={(t) => router.replace(`${pathname}?tab=${t}`)}>
      <TabsList className="flex-wrap">
        <TabsTrigger value="categories">Categories</TabsTrigger>
        {(Object.keys(MASTER_KINDS) as MasterKind[]).map((k) => <TabsTrigger key={k} value={k}>{MASTER_KINDS[k].label}</TabsTrigger>)}
      </TabsList>
      <TabsContent value="categories" className="mt-4"><CategoryTree /></TabsContent>
      {(Object.keys(MASTER_KINDS) as MasterKind[]).map((k) => <TabsContent key={k} value={k} className="mt-4">{tab === k && <MasterDataTab kind={k} />}</TabsContent>)}
    </Tabs>
  )
}

export default function CatalogPage() {
  return <><PageHeader title="Catalogue setup" description="Category hierarchy and master data used across listings, search and equivalence." /><Suspense><Catalog /></Suspense></>
}
