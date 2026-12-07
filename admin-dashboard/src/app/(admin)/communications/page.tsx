"use client"

import { Suspense, useState } from "react"
import { Loader2, Plus } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { ConfirmDialog } from "@/components/common/confirm-dialog"
import { Can } from "@/components/common/can"
import { DataTable } from "@/components/data-table/data-table"
import { DataToolbar, opts } from "@/components/data-table/toolbar"
import { announcements } from "@/features/admin/growth"
import { useListParams } from "@/hooks/use-list-params"
import { dateTime, humanize, num } from "@/lib/format"
import { BUYER_TYPE_LABELS, PERMISSIONS } from "@/lib/permissions"
import type { Announcement, BuyerType } from "@/types/domain"

function NewAnnouncement() {
  const [open, setOpen] = useState(false)
  const [v, setV] = useState({ title: "", body: "", audience: "all" as Announcement["audience"], buyerTypes: [] as BuyerType[], channels: ["in_app"] as Announcement["channels"], scheduledAt: "" })
  const create = announcements.useCreate({ success: "Announcement saved", onSuccess: () => setOpen(false) })
  const toggleCh = (c: Announcement["channels"][number]) => setV((x) => ({ ...x, channels: x.channels.includes(c) ? x.channels.filter((y) => y !== c) : [...x.channels, c] }))
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button><Plus /> New announcement</Button></DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader><DialogTitle>Announcement</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1"><Label htmlFor="at">Title</Label><Input id="at" value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} /></div>
          <div className="space-y-1"><Label htmlFor="ab">Message</Label><Textarea id="ab" rows={6} value={v.body} onChange={(e) => setV({ ...v, body: e.target.value })} />{v.channels.includes("sms") && <p className="text-xs text-muted-foreground">{v.body.length} chars · SMS sends the first 160 characters.</p>}</div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1"><Label>Audience</Label><Select value={v.audience} onValueChange={(a) => setV({ ...v, audience: a as Announcement["audience"] })}><SelectTrigger className="w-full"><SelectValue /></SelectTrigger><SelectContent>{["all", "buyers", "sellers", "admins"].map((a) => <SelectItem key={a} value={a}>{humanize(a)}</SelectItem>)}</SelectContent></Select></div>
            <div className="space-y-1"><Label htmlFor="as">Schedule (optional)</Label><Input id="as" type="datetime-local" value={v.scheduledAt} onChange={(e) => setV({ ...v, scheduledAt: e.target.value })} /></div>
          </div>
          {v.audience === "buyers" && <div className="grid grid-cols-2 gap-2">{(Object.keys(BUYER_TYPE_LABELS) as BuyerType[]).map((t) => <label key={t} className="flex items-center gap-2 text-xs"><Checkbox checked={v.buyerTypes.includes(t)} onCheckedChange={(c) => setV({ ...v, buyerTypes: c ? [...v.buyerTypes, t] : v.buyerTypes.filter((y) => y !== t) })} /> {BUYER_TYPE_LABELS[t]}</label>)}</div>}
          <fieldset className="flex gap-4"><legend className="mb-1 text-sm font-medium">Channels</legend>{(["in_app", "email", "sms"] as const).map((c) => <label key={c} className="flex items-center gap-2 text-sm"><Checkbox checked={v.channels.includes(c)} onCheckedChange={() => toggleCh(c)} /> {humanize(c)}</label>)}</fieldset>
        </div>
        <DialogFooter><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button disabled={v.title.length < 3 || v.body.length < 10 || !v.channels.length || create.isPending} onClick={() => create.mutate({ ...v, scheduledAt: v.scheduledAt ? new Date(v.scheduledAt).toISOString() : undefined })}>{create.isPending && <Loader2 className="animate-spin" />} Save draft</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function List() {
  const { params, setParams } = useListParams({ sort: "-createdAt" })
  const q = announcements.useList(params)
  const send = announcements.useAction("send", { success: "Announcement sent" })
  const cancel = announcements.useAction("cancel", { success: "Cancelled" })
  return (
    <>
      <DataToolbar params={params} setParams={setParams} searchPlaceholder="Title…" filters={[{ key: "status", label: "Status", options: opts(["draft", "scheduled", "sent", "cancelled"]) }]} />
      <DataTable query={q} params={params} setParams={setParams} columns={[
        { key: "t", header: "Announcement", cell: (a) => <div className="max-w-md"><p className="font-medium">{a.title}</p><p className="line-clamp-1 text-xs text-muted-foreground">{a.body}</p></div> },
        { key: "au", header: "Audience", cell: (a) => humanize(a.audience) },
        { key: "c", header: "Channels", hideOnMobile: true, cell: (a) => a.channels.map(humanize).join(", ") },
        { key: "w", header: "When", hideOnMobile: true, cell: (a) => dateTime(a.sentAt ?? a.scheduledAt) },
        { key: "st", header: "Delivery", hideOnMobile: true, cell: (a) => (a.stats ? `${num(a.stats.delivered)}/${num(a.stats.recipients)} delivered · ${num(a.stats.opened)} opened` : "—") },
        { key: "s", header: "Status", cell: (a) => <StatusBadge status={a.status} /> },
        { key: "x", header: <span className="sr-only">Actions</span>, align: "right", cell: (a) => (
          <Can permission={PERMISSIONS.communicationsManage}>
            <div className="flex justify-end gap-1">
              {a.status === "draft" && <ConfirmDialog title="Send now?" description={`Sends via ${a.channels.map(humanize).join(", ")} to ${humanize(a.audience)}.`} confirmLabel="Send" onConfirm={() => send.mutateAsync({ id: a.id })} trigger={<Button size="sm">Send</Button>} />}
              {["draft", "scheduled"].includes(a.status) && <ConfirmDialog title="Cancel announcement?" confirmLabel="Cancel it" destructive onConfirm={() => cancel.mutateAsync({ id: a.id })} trigger={<Button size="sm" variant="ghost">Cancel</Button>} />}
            </div>
          </Can>
        ) },
      ]} empty={{ title: "No announcements" }} />
    </>
  )
}

export default function AnnouncementsPage() { return <><PageHeader title="Announcements" description="Platform-wide in-app, email and SMS communications." actions={<Can permission={PERMISSIONS.communicationsManage}><NewAnnouncement /></Can>} /><Suspense><List /></Suspense></> }
