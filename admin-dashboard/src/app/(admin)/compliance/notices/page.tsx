"use client"

import { Suspense, useState } from "react"
import { Loader2, Plus, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Progress } from "@/components/ui/progress"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { PageHeader } from "@/components/common/page-header"
import { Can } from "@/components/common/can"
import { DataTable } from "@/components/data-table/data-table"
import { AsyncCombobox } from "@/components/shared/async-combobox"
import { notices, type ComplianceNotice } from "@/features/admin/compliance"
import { useListParams } from "@/hooks/use-list-params"
import { dateTime, humanize, num } from "@/lib/format"
import { BUYER_TYPE_LABELS, PERMISSIONS } from "@/lib/permissions"

function NewNotice() {
  const [open, setOpen] = useState(false)
  const [kind, setKind] = useState<ComplianceNotice["audience"]["kind"]>("orgs")
  const [orgs, setOrgs] = useState<{ id: string; name: string }[]>([])
  const [types, setTypes] = useState<string[]>([])
  const [subject, setSubject] = useState("")
  const [body, setBody] = useState("")
  const [ack, setAck] = useState(true)
  const create = notices.useCreate({ success: "Compliance notice sent", onSuccess: () => setOpen(false) })
  const valid = subject.length >= 5 && body.length >= 20 && (kind !== "orgs" || orgs.length) && (kind !== "buyer_types" || types.length)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button><Plus /> New notice</Button></DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader><DialogTitle>Compliance notice</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1"><Label>Audience</Label><Select value={kind} onValueChange={(v) => setKind(v as typeof kind)}><SelectTrigger className="w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="orgs">Specific organizations</SelectItem><SelectItem value="all_sellers">All sellers</SelectItem><SelectItem value="all_buyers">All buyers</SelectItem><SelectItem value="buyer_types">Buyer types</SelectItem></SelectContent></Select></div>
          {kind === "orgs" && (
            <div className="space-y-2">
              <AsyncCombobox<{ id: string; name: string; kind: string }> endpoint="/admin/organizations" placeholder="Search companies or buyers…" value={undefined} toOption={(o) => ({ value: o.id, label: o.name, hint: o.kind, raw: o })} onChange={(id, o) => o && !orgs.some((x) => x.id === id) && setOrgs((x) => [...x, { id, name: o.label }])} />
              <div className="flex flex-wrap gap-1.5">{orgs.map((o) => <span key={o.id} className="inline-flex items-center gap-1 rounded-full bg-accent px-2.5 py-1 text-xs">{o.name}<button type="button" aria-label="Remove" onClick={() => setOrgs((x) => x.filter((y) => y.id !== o.id))}><X className="size-3" /></button></span>)}</div>
            </div>
          )}
          {kind === "buyer_types" && <div className="grid grid-cols-2 gap-2">{Object.entries(BUYER_TYPE_LABELS).map(([k, l]) => <label key={k} className="flex items-center gap-2 text-sm"><Checkbox checked={types.includes(k)} onCheckedChange={(c) => setTypes((x) => (c ? [...x, k] : x.filter((y) => y !== k)))} /> {l}</label>)}</div>}
          <div className="space-y-1"><Label htmlFor="ns">Subject</Label><Input id="ns" value={subject} onChange={(e) => setSubject(e.target.value)} /></div>
          <div className="space-y-1"><Label htmlFor="nb">Notice</Label><Textarea id="nb" rows={6} value={body} onChange={(e) => setBody(e.target.value)} /></div>
          <label className="flex items-center gap-2 text-sm"><Checkbox checked={ack} onCheckedChange={(c) => setAck(!!c)} /> Require acknowledgement</label>
        </div>
        <DialogFooter><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button disabled={!valid || create.isPending} onClick={() => create.mutate({ subject, body, requiresAcknowledgement: ack, audience: { kind, orgIds: orgs.map((o) => o.id), buyerTypes: types } } as never)}>{create.isPending && <Loader2 className="animate-spin" />} Send notice</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function List() {
  const { params, setParams } = useListParams({ sort: "-sentAt" })
  const q = notices.useList(params)
  return <DataTable query={q} params={params} setParams={setParams} columns={[
    { key: "s", header: "Notice", cell: (n) => <div className="max-w-md"><p className="font-medium">{n.subject}</p><p className="line-clamp-1 text-xs text-muted-foreground">{n.body}</p></div> },
    { key: "a", header: "Audience", cell: (n) => humanize(n.audience.kind) },
    { key: "r", header: "Acknowledged", cell: (n) => n.requiresAcknowledgement ? <div className="min-w-32"><Progress value={n.recipients ? (n.acknowledged / n.recipients) * 100 : 0} className="h-1.5" /><p className="mt-1 text-xs tabular-nums">{num(n.acknowledged)} / {num(n.recipients)}</p></div> : `${num(n.recipients)} recipients` },
    { key: "d", header: "Sent", hideOnMobile: true, cell: (n) => `${dateTime(n.sentAt)} · ${n.createdBy.name}` },
  ]} empty={{ title: "No notices sent" }} />
}

export default function NoticesPage() {
  return <><PageHeader title="Compliance notices" description="Formal regulatory communications with acknowledgement tracking." actions={<Can permission={PERMISSIONS.complianceManage}><NewNotice /></Can>} /><Suspense><List /></Suspense></>
}
