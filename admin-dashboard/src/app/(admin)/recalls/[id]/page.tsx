"use client"

import { use, useState } from "react"
import Link from "next/link"
import { BellRing, FileText, Loader2, Plus } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Progress } from "@/components/ui/progress"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Textarea } from "@/components/ui/textarea"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { StatCard } from "@/components/common/stat-card"
import { ConfirmDialog } from "@/components/common/confirm-dialog"
import { Can } from "@/components/common/can"
import { QueryBoundary } from "@/components/common/states"
import { FileUpload } from "@/components/common/file-upload"
import { AuditTrail } from "@/components/admin/audit-trail"
import { DocumentViewer } from "@/components/admin/document-viewer"
import { recalls, useRecallActions, useRecallBuyers } from "@/features/admin/logistics"
import { date, dateTime, humanize, num } from "@/lib/format"
import { BUYER_TYPE_LABELS, PERMISSIONS } from "@/lib/permissions"
import type { FileRef, Recall } from "@/types/domain"

function ReportDialog({ id }: { id: string }) {
  const [open, setOpen] = useState(false)
  const [authority, setAuthority] = useState("Department of Drug Administration")
  const [ref, setRef] = useState("")
  const [at, setAt] = useState("")
  const [file, setFile] = useState<FileRef[]>([])
  const a = useRecallActions(id)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button size="sm" variant="outline"><Plus /> Record report</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Regulatory report</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1"><Label htmlFor="au">Authority</Label><Input id="au" value={authority} onChange={(e) => setAuthority(e.target.value)} /></div>
          <div className="grid grid-cols-2 gap-3"><div className="space-y-1"><Label htmlFor="rf">Reference no.</Label><Input id="rf" value={ref} onChange={(e) => setRef(e.target.value)} /></div><div className="space-y-1"><Label htmlFor="sa">Submitted on</Label><Input id="sa" type="date" value={at} onChange={(e) => setAt(e.target.value)} /></div></div>
          <FileUpload purpose="attachment" multiple={false} value={file} onChange={setFile} label="Attach submitted report" />
        </div>
        <DialogFooter><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button disabled={!authority || ref.length < 3 || !at || a.report.isPending} onClick={() => a.report.mutate({ authority, reference: ref, submittedAt: at, fileId: file[0]?.id }, { onSuccess: () => setOpen(false) })}>{a.report.isPending && <Loader2 className="animate-spin" />} Save</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function Instructions({ r }: { r: Recall }) {
  const [edit, setEdit] = useState(false)
  const [text, setText] = useState(r.quarantineInstructions ?? "")
  const a = useRecallActions(r.id)
  return (
    <Card>
      <CardHeader><CardTitle className="text-base">Quarantine instructions</CardTitle><CardAction>{!edit && r.status !== "closed" && <Can permission={PERMISSIONS.recallsManage}><Button size="sm" variant="ghost" onClick={() => setEdit(true)}>Edit</Button></Can>}</CardAction></CardHeader>
      <CardContent>
        {edit ? (
          <div className="space-y-2"><Textarea rows={4} value={text} onChange={(e) => setText(e.target.value)} aria-label="Instructions" /><div className="flex justify-end gap-2"><Button variant="outline" size="sm" onClick={() => setEdit(false)}>Cancel</Button><Button size="sm" disabled={text.length < 10 || a.updateInstructions.isPending} onClick={() => a.updateInstructions.mutate({ quarantineInstructions: text }, { onSuccess: () => setEdit(false) })}>Save & re-send</Button></div></div>
        ) : <p className="whitespace-pre-line text-sm">{r.quarantineInstructions ?? "None provided."}</p>}
      </CardContent>
    </Card>
  )
}

export default function RecallDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const q = recalls.useOne(id)
  const [status, setStatus] = useState("all")
  const buyers = useRecallBuyers(id, status === "all" ? undefined : status)
  const a = useRecallActions(id)
  return (
    <QueryBoundary query={q}>
      {(r) => {
        const pending = (buyers.data ?? []).filter((b) => ["pending", "notified", "unreachable"].includes(b.status)).map((b) => b.buyer.id)
        const canClose = r.returnedQty + (buyers.data ?? []).reduce((s, b) => s + (b.quarantinedQty ?? 0), 0) >= r.totalQty || r.status === "completed"
        return (
          <>
            <PageHeader
              title={<span className="flex flex-wrap items-center gap-2">{r.number} <StatusBadge status={r.status} /> <StatusBadge tone={r.severity === "class_i" ? "danger" : "warning"} label={humanize(r.severity).replace("Class i", "Class I")} /></span>}
              description={<>{r.product.name} · <Link href={`/companies/${r.company.id}`} className="hover:underline">{r.company.name}</Link> · batches <span className="font-mono">{r.batchNumbers.join(", ")}</span> · initiated {date(r.initiatedAt)} by {r.initiatedBy}</>}
              actions={r.status !== "closed" && (
                <Can permission={PERMISSIONS.recallsManage}>
                  <ConfirmDialog title="Send recall notifications?" description={`Notifies ${pending.length} buyer(s) who haven't acknowledged, via in-app, email and SMS.`} confirmLabel="Send" onConfirm={() => a.notify.mutateAsync({ buyerIds: pending, channels: ["in_app", "email", "sms"] })} trigger={<Button variant="outline" disabled={!pending.length}><BellRing /> Notify / remind</Button>} />
                  <ConfirmDialog title="Close recall?" description={canClose ? "All affected stock is returned or quarantined." : "Not all stock is accounted for. Closing requires a written justification."} destructive confirmLabel="Close recall" reasonLabel="Closure summary (included in regulatory record)" onConfirm={(s) => a.close.mutateAsync({ summary: s! })} trigger={<Button>Close recall</Button>} />
                </Can>
              )}
            />
            <p className="mb-6 rounded-lg border bg-red-50 p-3 text-sm text-red-900"><b>Reason:</b> {r.reason}</p>
            <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
              <StatCard label="Affected buyers" value={num(r.affectedBuyers)} />
              <StatCard label="Notified" value={num(r.notified)} />
              <StatCard label="Acknowledged" value={num(r.acknowledged)} tone="success" />
              <StatCard label="Quarantined" value={num(r.quarantined)} tone="warning" />
              <Card className="gap-2 p-4"><p className="text-sm text-muted-foreground">Stock recovered</p><p className="text-2xl font-semibold tabular-nums">{num(r.returnedQty)} / {num(r.totalQty)}</p><Progress value={r.totalQty ? (r.returnedQty / r.totalQty) * 100 : 0} className="h-1.5" /></Card>
            </div>
            <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
              <Card className="xl:col-span-2">
                <CardHeader><CardTitle className="text-base">Affected buyers (from batch traceability)</CardTitle><CardAction><Select value={status} onValueChange={setStatus}><SelectTrigger size="sm" className="w-40"><SelectValue /></SelectTrigger><SelectContent>{["all", "pending", "notified", "acknowledged", "quarantined", "returned", "unreachable"].map((s) => <SelectItem key={s} value={s}>{humanize(s)}</SelectItem>)}</SelectContent></Select></CardAction></CardHeader>
                <CardContent className="overflow-x-auto">
                  <Table>
                    <TableHeader><TableRow><TableHead>Buyer</TableHead><TableHead>Orders / batches</TableHead><TableHead className="text-right">Qty</TableHead><TableHead>Notified</TableHead><TableHead>Ack.</TableHead><TableHead className="text-right">Quar. / ret.</TableHead><TableHead>Status</TableHead></TableRow></TableHeader>
                    <TableBody>{buyers.data?.map((b) => (
                      <TableRow key={b.id}>
                        <TableCell><Link href={`/buyers/${b.buyer.id}`} className="font-medium hover:underline">{b.buyer.name}</Link><p className="text-xs text-muted-foreground">{BUYER_TYPE_LABELS[b.buyer.type]}</p></TableCell>
                        <TableCell className="text-xs">{b.orders.join(", ")}<p className="font-mono text-muted-foreground">{b.batchNumbers.join(", ")}</p></TableCell>
                        <TableCell className="text-right tabular-nums">{num(b.quantity)}</TableCell>
                        <TableCell className="text-xs">{b.notifiedAt ? dateTime(b.notifiedAt) : "—"}</TableCell>
                        <TableCell className="text-xs">{b.acknowledgedAt ? dateTime(b.acknowledgedAt) : "—"}</TableCell>
                        <TableCell className="text-right tabular-nums">{num(b.quarantinedQty ?? 0)} / {num(b.returnedQty ?? 0)}</TableCell>
                        <TableCell><StatusBadge status={b.status === "unreachable" ? "failed" : b.status === "acknowledged" ? "approved" : b.status} label={humanize(b.status)} /></TableCell>
                      </TableRow>
                    ))}</TableBody>
                  </Table>
                  {buyers.data?.length === 0 && <p className="p-4 text-sm text-muted-foreground">No buyers in this state.</p>}
                </CardContent>
              </Card>
              <div className="space-y-6">
                <Instructions r={r} />
                <Card>
                  <CardHeader><CardTitle className="flex items-center gap-2 text-base"><FileText className="size-4" /> Regulatory reports</CardTitle><CardAction><Can permission={PERMISSIONS.recallsManage}><ReportDialog id={r.id} /></Can></CardAction></CardHeader>
                  <CardContent className="space-y-2">
                    {r.regulatoryReports.length === 0 ? <p className="text-sm text-muted-foreground">None recorded.</p> : r.regulatoryReports.map((rep) => (
                      <div key={rep.id} className="flex items-start justify-between gap-2 text-sm"><div><p className="font-medium">{rep.authority}</p><p className="text-xs text-muted-foreground">Ref {rep.reference} · {date(rep.submittedAt)} · {rep.recordedBy.name}</p></div>{rep.file && <DocumentViewer fileId={rep.file.id} name={rep.file.name} mimeType={rep.file.mimeType} />}</div>
                    ))}
                  </CardContent>
                </Card>
                <Card><CardHeader><CardTitle className="text-base">Recall log</CardTitle></CardHeader><CardContent><AuditTrail type="recall" id={r.id} /></CardContent></Card>
              </div>
            </div>
          </>
        )
      }}
    </QueryBoundary>
  )
}
