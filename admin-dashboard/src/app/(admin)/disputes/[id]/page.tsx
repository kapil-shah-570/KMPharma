"use client"

import { use, useState } from "react"
import Link from "next/link"
import { ArrowUpCircle, Gavel, Loader2, Lock, Paperclip, Send, UserCheck } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { ConfirmDialog } from "@/components/common/confirm-dialog"
import { Can } from "@/components/common/can"
import { QueryBoundary } from "@/components/common/states"
import { FileUpload } from "@/components/common/file-upload"
import { AuditTrail } from "@/components/admin/audit-trail"
import { DocumentViewer } from "@/components/admin/document-viewer"
import { Facts } from "@/components/admin/facts"
import { disputes } from "@/features/admin/orders"
import { date, dateTime, humanize, money } from "@/lib/format"
import { PERMISSIONS } from "@/lib/permissions"
import { cn } from "@/lib/utils"
import type { Dispute, FileRef } from "@/types/domain"

function ResolveDialog({ d }: { d: Dispute }) {
  const [open, setOpen] = useState(false)
  const [decision, setDecision] = useState<NonNullable<Dispute["resolution"]>["decision"]>("favour_buyer")
  const [refund, setRefund] = useState<number | "">(d.amount ?? "")
  const [summary, setSummary] = useState("")
  const resolve = disputes.useAction<{ decision: string; refundAmount?: number; summary: string }>("resolve", { success: "Resolution recorded and parties notified", invalidate: ["finance", "orders"] })
  const needsRefund = decision === "favour_buyer" || decision === "split"
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button><Gavel /> Resolve</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Resolution decision</DialogTitle><DialogDescription>Refunds are posted as auditable financial adjustments. This requires MFA confirmation.</DialogDescription></DialogHeader>
        <RadioGroup value={decision} onValueChange={(v) => setDecision(v as typeof decision)} className="space-y-1">
          {[["favour_buyer", "In favour of buyer"], ["favour_seller", "In favour of seller"], ["split", "Partial / split outcome"], ["no_action", "No action required"]].map(([v, l]) => <label key={v} className="flex items-center gap-2 text-sm"><RadioGroupItem value={v} /> {l}</label>)}
        </RadioGroup>
        {needsRefund && <div className="space-y-1"><Label htmlFor="ra">Refund amount</Label><Input id="ra" type="number" min={0} max={d.amount} value={refund} onChange={(e) => setRefund(e.target.value === "" ? "" : Number(e.target.value))} /></div>}
        <div className="space-y-1"><Label htmlFor="rs">Decision summary (shared with both parties)</Label><Textarea id="rs" rows={4} value={summary} onChange={(e) => setSummary(e.target.value)} /></div>
        <DialogFooter><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button disabled={summary.trim().length < 20 || (needsRefund && (refund === "" || refund < 0 || (d.amount !== undefined && refund > d.amount))) || resolve.isPending} onClick={() => resolve.mutate({ id: d.id, body: { decision, refundAmount: needsRefund ? Number(refund) : undefined, summary: summary.trim() } }, { onSuccess: () => setOpen(false) })}>{resolve.isPending && <Loader2 className="animate-spin" />} Record decision</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export default function DisputeDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const q = disputes.useOne(id)
  const message = disputes.useAction<{ to: "buyer" | "seller" | "both"; message: string; attachmentIds: string[] }>("messages", { success: "Message sent" })
  const note = disputes.useAction<{ note: string }>("notes", { success: "Internal note added" })
  const assign = disputes.useAction("assign-to-me", { success: "Assigned to you" })
  const escalate = disputes.useAction<{ reason: string }>("escalate", { success: "Escalated" })
  const requestInfo = disputes.useAction<{ party: string; message: string }>("request-info", { success: "Information requested" })
  const [to, setTo] = useState<"buyer" | "seller" | "both">("both")
  const [text, setText] = useState("")
  const [files, setFiles] = useState<FileRef[]>([])
  const [noteText, setNoteText] = useState("")

  return (
    <QueryBoundary query={q}>
      {(d) => {
        const open = !["resolved", "closed"].includes(d.status)
        return (
          <>
            <PageHeader
              title={<span className="flex flex-wrap items-center gap-2">{d.subject} <StatusBadge status={d.status} />{d.escalationLevel > 0 && <StatusBadge tone="danger" label={`Escalation L${d.escalationLevel}`} />}</span>}
              description={`${d.number} · ${humanize(d.category)} · raised by ${d.raisedBy} · ${dateTime(d.createdAt)}${d.slaDueAt ? ` · SLA ${dateTime(d.slaDueAt)}` : ""}`}
              actions={open && (
                <Can permission={PERMISSIONS.disputesResolve}>
                  {!d.assignee && <Button variant="outline" onClick={() => assign.mutate({ id: d.id })}><UserCheck /> Assign to me</Button>}
                  <ConfirmDialog title="Request information" confirmLabel="Send request" reasonLabel="What do you need?" onConfirm={(m) => requestInfo.mutateAsync({ id: d.id, body: { party: to, message: m! } })} trigger={<Button variant="outline">Request info</Button>} />
                  {d.escalationLevel < 2 && <ConfirmDialog title={`Escalate to level ${d.escalationLevel + 1}?`} description={d.escalationLevel === 0 ? "Routes to a senior dispute officer." : "Routes to compliance/legal review."} destructive confirmLabel="Escalate" reasonLabel="Reason" onConfirm={(r) => escalate.mutateAsync({ id: d.id, body: { reason: r! } })} trigger={<Button variant="outline"><ArrowUpCircle /> Escalate</Button>} />}
                  <ResolveDialog d={d} />
                </Can>
              )}
            />
            <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
              <div className="min-w-0 space-y-4 xl:col-span-2">
                <Card className="p-4 text-sm"><p className="whitespace-pre-wrap">{d.description}</p></Card>
                {d.resolution && <Card className="gap-1 border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900"><p className="font-medium">{humanize(d.resolution.decision)}{d.resolution.refundAmount ? ` · refund ${money(d.resolution.refundAmount)}` : ""}</p><p>{d.resolution.summary}</p><p className="text-xs">by {d.resolution.decidedBy.name} · {dateTime(d.resolution.decidedAt)}</p></Card>}
                <Tabs defaultValue="thread">
                  <TabsList><TabsTrigger value="thread">Thread ({d.messages.length})</TabsTrigger><TabsTrigger value="notes"><Lock className="size-3.5" /> Internal notes ({d.internalNotes.length})</TabsTrigger><TabsTrigger value="audit">Audit</TabsTrigger></TabsList>
                  <TabsContent value="thread" className="mt-4 space-y-3">
                    {d.messages.map((m) => (
                      <Card key={m.id} className={cn("gap-1 p-4 text-sm", m.side === "admin" ? "border-primary/30 bg-accent/30" : m.side === "buyer" ? "mr-8" : "ml-8")}>
                        <p className="text-xs font-medium">{m.author} <span className="text-muted-foreground">({m.side === "admin" ? "Marketplace" : m.side}) · {dateTime(m.createdAt)}</span></p>
                        <p className="whitespace-pre-wrap">{m.message}</p>
                        {m.attachments.map((a) => <DocumentViewer key={a.id} fileId={a.id} name={a.name} mimeType={a.mimeType} label={a.name} />)}
                      </Card>
                    ))}
                    {open && (
                      <Can permission={PERMISSIONS.disputesResolve}>
                        <Card><CardContent className="space-y-2">
                          <div className="flex items-center gap-2"><Label>To</Label><Select value={to} onValueChange={(v) => setTo(v as typeof to)}><SelectTrigger className="w-40"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="both">Both parties</SelectItem><SelectItem value="buyer">Buyer only</SelectItem><SelectItem value="seller">Seller only</SelectItem></SelectContent></Select></div>
                          <Textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} aria-label="Message" />
                          <FileUpload purpose="attachment" value={files} onChange={setFiles} label="Attach files" />
                          <div className="flex justify-end"><Button disabled={text.trim().length < 2 || message.isPending} onClick={() => message.mutate({ id: d.id, body: { to, message: text.trim(), attachmentIds: files.map((f) => f.id) } }, { onSuccess: () => { setText(""); setFiles([]) } })}>{message.isPending ? <Loader2 className="animate-spin" /> : <Send />} Send</Button></div>
                        </CardContent></Card>
                      </Can>
                    )}
                  </TabsContent>
                  <TabsContent value="notes" className="mt-4 space-y-3">
                    {d.internalNotes.map((n) => <Card key={n.id} className="gap-1 border-dashed p-3 text-sm"><p className="text-xs font-medium">{n.author.name} · {dateTime(n.createdAt)}</p><p className="whitespace-pre-wrap">{n.note}</p></Card>)}
                    <Can permission={PERMISSIONS.disputesRead}>
                      <Textarea rows={2} value={noteText} onChange={(e) => setNoteText(e.target.value)} placeholder="Visible to administrators only" aria-label="Internal note" />
                      <div className="flex justify-end"><Button size="sm" variant="outline" disabled={noteText.trim().length < 2 || note.isPending} onClick={() => note.mutate({ id: d.id, body: { note: noteText.trim() } }, { onSuccess: () => setNoteText("") })}>Add note</Button></div>
                    </Can>
                  </TabsContent>
                  <TabsContent value="audit" className="mt-4"><Card><CardContent><AuditTrail type="dispute" id={d.id} /></CardContent></Card></TabsContent>
                </Tabs>
              </div>
              <div className="space-y-4">
                <Card><CardHeader><CardTitle className="text-base">Case</CardTitle></CardHeader><CardContent>
                  <Facts cols={2} items={[["Buyer", <Link key="b" href={`/buyers/${d.buyer.id}`} className="hover:underline">{d.buyer.name}</Link>], ["Seller", <Link key="s" href={`/companies/${d.seller.id}`} className="hover:underline">{d.seller.name}</Link>], ["Order", d.order ? <Link key="o" href={`/orders/${d.order.id}`} className="hover:underline">{d.order.number}</Link> : "—"], ["Amount in dispute", money(d.amount)], ["Assignee", d.assignee?.name ?? "Unassigned"], ["SLA due", date(d.slaDueAt)]]} />
                </CardContent></Card>
                <Card><CardHeader><CardTitle className="flex items-center gap-2 text-base"><Paperclip className="size-4" /> Evidence ({d.evidence.length})</CardTitle></CardHeader><CardContent className="space-y-2">
                  {d.evidence.length === 0 ? <p className="text-sm text-muted-foreground">No evidence attached.</p> : d.evidence.map((e) => <div key={e.id} className="flex items-center justify-between gap-2 text-sm"><span className="truncate">{e.name} <span className="text-xs text-muted-foreground">· {e.uploadedBy}</span></span><DocumentViewer fileId={e.id} name={e.name} mimeType={e.mimeType} /></div>)}
                </CardContent></Card>
              </div>
            </div>
          </>
        )
      }}
    </QueryBoundary>
  )
}
