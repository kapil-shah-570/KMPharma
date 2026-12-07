"use client"

import { Suspense, useState } from "react"
import { Loader2, Pencil, Send } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { Can } from "@/components/common/can"
import { DataTable } from "@/components/data-table/data-table"
import { DataToolbar } from "@/components/data-table/toolbar"
import { templates } from "@/features/admin/growth"
import { useListParams } from "@/hooks/use-list-params"
import { ago, humanize } from "@/lib/format"
import { PERMISSIONS } from "@/lib/permissions"
import type { NotificationTemplate } from "@/types/domain"

function EditTemplate({ t }: { t: NotificationTemplate }) {
  const [open, setOpen] = useState(false)
  const [subject, setSubject] = useState(t.subject ?? "")
  const [body, setBody] = useState(t.body)
  const [active, setActive] = useState(t.active)
  const [to, setTo] = useState("")
  const update = templates.useUpdate({ success: `Saved as v${t.version + 1}`, onSuccess: () => setOpen(false) })
  const test = templates.useAction<{ to: string }>("test", { success: "Test sent" })
  const unknown = [...body.matchAll(/{{\s*(\w+)\s*}}/g)].map((m) => m[1]).filter((v) => !t.variables.includes(v))
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (o) { setSubject(t.subject ?? ""); setBody(t.body); setActive(t.active) } }}>
      <DialogTrigger asChild><Button variant="ghost" size="icon" aria-label={`Edit ${t.name}`}><Pencil /></Button></DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader><DialogTitle>{t.name} · {humanize(t.channel)}</DialogTitle><DialogDescription>Variables: {t.variables.map((v) => <code key={v} className="mr-1 rounded bg-muted px-1 text-xs">{`{{${v}}}`}</code>)}</DialogDescription></DialogHeader>
        <div className="space-y-3">
          {t.channel === "email" && <div className="space-y-1"><Label htmlFor="ts">Subject</Label><Input id="ts" value={subject} onChange={(e) => setSubject(e.target.value)} /></div>}
          <div className="space-y-1"><Label htmlFor="tb">Body</Label><Textarea id="tb" rows={10} className="font-mono text-xs" value={body} onChange={(e) => setBody(e.target.value)} />{t.channel === "sms" && <p className="text-xs text-muted-foreground">{body.length} / 160 characters</p>}</div>
          {unknown.length > 0 && <p className="text-xs text-destructive">Unknown variables: {unknown.join(", ")}</p>}
          <label className="flex items-center gap-2 text-sm"><Switch checked={active} onCheckedChange={setActive} /> Active</label>
          <div className="flex items-end gap-2 rounded-lg border p-3"><div className="flex-1 space-y-1"><Label htmlFor="tt">Send test to</Label><Input id="tt" value={to} onChange={(e) => setTo(e.target.value)} placeholder={t.channel === "sms" ? "+977…" : "you@example.com"} /></div><Button variant="outline" disabled={!to || test.isPending} onClick={() => test.mutate({ id: t.id, body: { to } })}><Send /> Test</Button></div>
        </div>
        <DialogFooter><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button disabled={!body.trim() || unknown.length > 0 || update.isPending} onClick={() => update.mutate({ id: t.id, body: { subject: subject || undefined, body, active } })}>{update.isPending && <Loader2 className="animate-spin" />} Save</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function Templates() {
  const { params, setParams } = useListParams({ sort: "key" })
  const list = templates.useList(params)
  return (
    <>
      <DataToolbar params={params} setParams={setParams} searchPlaceholder="Template key or name…" filters={[{ key: "channel", label: "Channel", options: [{ value: "email", label: "Email" }, { value: "sms", label: "SMS" }, { value: "in_app", label: "In-app" }] }]} />
      <DataTable query={list} params={params} setParams={setParams} columns={[
        { key: "n", header: "Template", cell: (t) => <div><p className="font-medium">{t.name}</p><p className="font-mono text-xs text-muted-foreground">{t.key}</p></div> },
        { key: "c", header: "Channel", cell: (t) => humanize(t.channel) },
        { key: "v", header: "Version", cell: (t) => `v${t.version} · ${ago(t.updatedAt)}` },
        { key: "s", header: "Status", cell: (t) => <StatusBadge status={t.active ? "active" : "inactive"} /> },
        { key: "x", header: <span className="sr-only">Edit</span>, align: "right", cell: (t) => <Can permission={PERMISSIONS.communicationsManage}><EditTemplate t={t} /></Can> },
      ]} empty={{ title: "No templates" }} />
    </>
  )
}

export default function TemplatesPage() { return <><PageHeader title="Notification templates" description="Email, SMS and in-app templates used by system events." /><Suspense><Templates /></Suspense></> }
