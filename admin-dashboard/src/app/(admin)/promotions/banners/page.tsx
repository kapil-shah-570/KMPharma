"use client"

import { Suspense, useState } from "react"
import { Loader2, Pause, Play, Plus, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { ConfirmDialog } from "@/components/common/confirm-dialog"
import { Can } from "@/components/common/can"
import { FileUpload } from "@/components/common/file-upload"
import { SmartImage } from "@/components/common/smart-image"
import { DataTable } from "@/components/data-table/data-table"
import { banners } from "@/features/admin/growth"
import { useListParams } from "@/hooks/use-list-params"
import { date, humanize, num } from "@/lib/format"
import { BUYER_TYPE_LABELS, PERMISSIONS } from "@/lib/permissions"
import type { Banner, BuyerType, FileRef } from "@/types/domain"

/** What the slide will look like on the buyer home page (same proportions and text overlay). */
function SlidePreview({ image, title, subtitle, cta, hasLink }: { image?: string; title: string; subtitle: string; cta: string; hasLink: boolean }) {
  return (
    <div className="relative aspect-[4/1] w-full overflow-hidden rounded-lg bg-muted">
      {image ? <SmartImage src={image} alt="" width={800} height={200} sizes="560px" className="absolute inset-0 size-full object-cover" /> : <div className="absolute inset-0 flex items-center justify-center text-xs text-muted-foreground">Upload an image to preview</div>}
      {image && <div className="absolute inset-0 bg-gradient-to-r from-black/65 via-black/30 to-transparent" />}
      {image && (
        <div className="relative flex h-full max-w-[70%] flex-col justify-center gap-1 px-4 text-white">
          <p className="line-clamp-1 text-sm font-semibold">{title || "Banner title"}</p>
          {subtitle && <p className="line-clamp-1 text-[11px] text-white/85">{subtitle}</p>}
          {hasLink && <span className="mt-0.5 w-fit rounded bg-white px-2 py-0.5 text-[10px] font-medium text-black">{cta || "Learn more"}</span>}
        </div>
      )}
    </div>
  )
}

function NewBanner() {
  const [open, setOpen] = useState(false)
  const [title, setTitle] = useState("")
  const [subtitle, setSubtitle] = useState("")
  const [cta, setCta] = useState("")
  const [link, setLink] = useState("")
  const [img, setImg] = useState<FileRef[]>([])
  const [audience, setAud] = useState<Banner["audience"]>("all")
  const [types, setTypes] = useState<BuyerType[]>([])
  const [pos, setPos] = useState(1)
  const [s, setS] = useState("")
  const [e, setE] = useState("")
  const create = banners.useCreate({ success: "Banner added to the home-page slider", onSuccess: () => { setOpen(false); setTitle(""); setSubtitle(""); setCta(""); setLink(""); setImg([]) } })
  const linkOk = !link || (link.startsWith("/") && !link.startsWith("//")) || link.startsWith("https://")
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button><Plus /> New banner</Button></DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Home-page slider banner</DialogTitle>
          <DialogDescription>Shown in the auto-rotating slider at the top of the buyer marketplace home page, in position order.</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2"><FileUpload purpose="banner" multiple={false} accept="image/png,image/jpeg,image/webp" value={img} onChange={setImg} label="Banner image (wide, 1600×400 recommended)" /></div>
          <div className="space-y-1 sm:col-span-2"><Label htmlFor="bt">Headline</Label><Input id="bt" maxLength={120} value={title} onChange={(x) => setTitle(x.target.value)} placeholder="e.g. Festival offers on antibiotics" /></div>
          <div className="space-y-1 sm:col-span-2"><Label htmlFor="bsub">Subtitle (optional)</Label><Input id="bsub" maxLength={200} value={subtitle} onChange={(x) => setSubtitle(x.target.value)} placeholder="e.g. Up to 15% off from verified suppliers" /></div>
          <div className="space-y-1"><Label htmlFor="bl">Link (site path or https URL)</Label><Input id="bl" value={link} onChange={(x) => setLink(x.target.value)} placeholder="/search?offers=true" />{!linkOk && <p className="text-xs text-destructive">Use a path like /search?offers=true or an https:// URL.</p>}</div>
          <div className="space-y-1"><Label htmlFor="bc">Button label</Label><Input id="bc" maxLength={30} value={cta} onChange={(x) => setCta(x.target.value)} placeholder="Shop now" disabled={!link} /></div>
          <div className="space-y-1"><Label>Audience</Label><Select value={audience} onValueChange={(v) => setAud(v as Banner["audience"])}><SelectTrigger className="w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">Everyone</SelectItem><SelectItem value="guests">Visitors (not signed in)</SelectItem><SelectItem value="buyers">Signed-in buyers</SelectItem></SelectContent></Select></div>
          <div className="space-y-1"><Label htmlFor="bp">Position (1 = first)</Label><Input id="bp" type="number" min={1} max={100} value={pos} onChange={(x) => setPos(Number(x.target.value))} /></div>
          {audience === "buyers" && <div className="grid grid-cols-2 gap-2 sm:col-span-2"><p className="col-span-2 text-xs text-muted-foreground">Only these buyer types (none selected = all buyers)</p>{(Object.keys(BUYER_TYPE_LABELS) as BuyerType[]).map((t) => <label key={t} className="flex items-center gap-2 text-xs"><Checkbox checked={types.includes(t)} onCheckedChange={(c) => setTypes((p) => (c ? [...p, t] : p.filter((x) => x !== t)))} />{BUYER_TYPE_LABELS[t]}</label>)}</div>}
          <div className="space-y-1"><Label htmlFor="bs">Starts</Label><Input id="bs" type="date" value={s} onChange={(x) => setS(x.target.value)} /></div>
          <div className="space-y-1"><Label htmlFor="be">Ends</Label><Input id="be" type="date" value={e} onChange={(x) => setE(x.target.value)} /></div>
          <div className="space-y-1 sm:col-span-2"><Label>Preview</Label><SlidePreview image={img[0]?.url} title={title} subtitle={subtitle} cta={cta} hasLink={!!link && linkOk} /></div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
          <Button disabled={title.trim().length < 2 || !img.length || !s || !e || e <= s || !linkOk || create.isPending} onClick={() => create.mutate({ title: title.trim(), subtitle: subtitle.trim() || undefined, ctaLabel: link ? cta.trim() || undefined : undefined, imageId: img[0].id, linkUrl: link || undefined, audience, buyerTypes: types, position: pos, startsAt: s, endsAt: e })}>
            {create.isPending && <Loader2 className="animate-spin" />} Publish banner
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function Banners() {
  const { params, setParams } = useListParams({ sort: "position" })
  const list = banners.useList(params)
  const end = banners.useAction("end", { success: "Banner ended" })
  const update = banners.useUpdate({ success: "Banner updated" })
  const remove = banners.useRemove({ success: "Banner deleted" })
  return (
    <DataTable
      query={list}
      params={params}
      setParams={setParams}
      columns={[
        { key: "i", header: "Banner", cell: (b) => <div className="flex items-center gap-3">{b.image?.url ? <SmartImage src={b.image.url} alt="" width={112} height={28} sizes="112px" className="h-7 w-28 rounded object-cover" /> : <span className="h-7 w-28 rounded bg-muted" />}<div><p className="font-medium">{b.title}</p>{b.subtitle && <p className="line-clamp-1 text-xs text-muted-foreground">{b.subtitle}</p>}</div></div> },
        { key: "p", header: "Position", align: "right", cell: (b) => <span className="tabular-nums">{b.position}</span> },
        { key: "a", header: "Audience", hideOnMobile: true, cell: (b) => (b.audience === "all" ? "Everyone" : b.audience === "guests" ? "Visitors" : `Buyers${b.buyerTypes?.length ? ` (${b.buyerTypes.length} types)` : ""}`) },
        { key: "d", header: "Schedule", hideOnMobile: true, cell: (b) => `${date(b.startsAt)} – ${date(b.endsAt)}` },
        { key: "perf", header: "Performance", hideOnMobile: true, cell: (b) => <span className="text-xs">{num(b.impressions)} views · {num(b.clicks)} clicks{b.impressions ? ` · ${((b.clicks / b.impressions) * 100).toFixed(1)}% CTR` : ""}</span> },
        { key: "s", header: "Status", cell: (b) => <StatusBadge status={b.status === "draft" ? "paused" : b.status} label={b.status === "draft" ? "Paused" : humanize(b.status)} /> },
        { key: "x", header: <span className="sr-only">Actions</span>, align: "right", cell: (b) => (
          <Can permission={PERMISSIONS.promotionsManage}>
            <div className="flex justify-end gap-1">
              {(b.status === "active" || b.status === "scheduled") && <Button size="sm" variant="ghost" aria-label={`Pause ${b.title}`} onClick={() => update.mutate({ id: b.id, body: { status: "paused" } })}><Pause /></Button>}
              {b.status === "draft" && <Button size="sm" variant="ghost" aria-label={`Resume ${b.title}`} onClick={() => update.mutate({ id: b.id, body: { status: "active" } })}><Play /></Button>}
              {b.status !== "ended" && <ConfirmDialog title="End this banner now?" description="It disappears from the home-page slider immediately." confirmLabel="End banner" onConfirm={() => end.mutateAsync({ id: b.id })} trigger={<Button size="sm" variant="ghost">End</Button>} />}
              <ConfirmDialog title="Delete this banner?" description="Its view and click history is deleted too." destructive confirmLabel="Delete" onConfirm={() => remove.mutateAsync(b.id)} trigger={<Button size="sm" variant="ghost" aria-label={`Delete ${b.title}`}><Trash2 /></Button>} />
            </div>
          </Can>
        ) },
      ]}
      empty={{ title: "No banners yet", description: "Add one to show it in the slider at the top of the buyer home page." }}
    />
  )
}

export default function BannersPage() {
  return (
    <>
      <PageHeader title="Home-page slider" description="Marketing banners that rotate automatically at the top of the buyer marketplace home page." actions={<Can permission={PERMISSIONS.promotionsManage}><NewBanner /></Can>} />
      <Suspense><Banners /></Suspense>
    </>
  )
}
