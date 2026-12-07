"use client"

import { use, useState } from "react"
import { Loader2, Lock, Send, UserCheck } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { Can } from "@/components/common/can"
import { QueryBoundary } from "@/components/common/states"
import { FileUpload } from "@/components/common/file-upload"
import { DocumentViewer } from "@/components/admin/document-viewer"
import { tickets } from "@/features/admin/growth"
import { dateTime, humanize } from "@/lib/format"
import { PERMISSIONS } from "@/lib/permissions"
import { cn } from "@/lib/utils"
import type { FileRef } from "@/types/domain"

export default function TicketDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const q = tickets.useOne(id)
  const reply = tickets.useAction<{ text: string; internal: boolean; attachmentIds: string[]; status?: string }>("messages", { success: "Saved" })
  const assign = tickets.useAction("assign-to-me", { success: "Assigned to you" })
  const setStatus = tickets.useAction<{ status: string }>("status", { success: "Status updated" })
  const setPriority = tickets.useAction<{ priority: string }>("priority", { success: "Priority updated" })
  const [text, setText] = useState("")
  const [internal, setInternal] = useState(false)
  const [files, setFiles] = useState<FileRef[]>([])
  return (
    <QueryBoundary query={q}>
      {(t) => (
        <>
          <PageHeader
            title={<span className="flex flex-wrap items-center gap-2">{t.subject} <StatusBadge status={t.status} /></span>}
            description={`${t.number} · ${t.requester.orgName} (${t.requester.side}) · ${humanize(t.category)} · opened ${dateTime(t.createdAt)}`}
            actions={
              <Can permission={PERMISSIONS.supportManage}>
                {!t.assignee && <Button variant="outline" onClick={() => assign.mutate({ id: t.id })}><UserCheck /> Assign to me</Button>}
                <Select value={t.priority} onValueChange={(p) => setPriority.mutate({ id: t.id, body: { priority: p } })}><SelectTrigger className="w-32" aria-label="Priority"><SelectValue /></SelectTrigger><SelectContent>{["low", "medium", "high", "urgent"].map((p) => <SelectItem key={p} value={p}>{humanize(p)}</SelectItem>)}</SelectContent></Select>
                <Select value={t.status} onValueChange={(s) => setStatus.mutate({ id: t.id, body: { status: s } })}><SelectTrigger className="w-40" aria-label="Status"><SelectValue /></SelectTrigger><SelectContent>{["open", "in_progress", "awaiting_reply", "resolved", "closed"].map((s) => <SelectItem key={s} value={s}>{humanize(s)}</SelectItem>)}</SelectContent></Select>
              </Can>
            }
          />
          <div className="mx-auto max-w-3xl space-y-3">
            {t.messages.map((m) => (
              <Card key={m.id} className={cn("gap-1 p-4 text-sm", m.internal && "border-dashed border-amber-300 bg-amber-50/50", !m.internal && m.author.side === "admin" && "border-primary/30 bg-accent/30")}>
                <p className="text-xs font-medium">{m.internal && <Lock className="mr-1 inline size-3" />}{m.author.name} <span className="text-muted-foreground">({m.internal ? "internal note" : m.author.side}) · {dateTime(m.createdAt)}</span></p>
                <p className="whitespace-pre-wrap">{m.text}</p>
                <div className="flex flex-wrap gap-1">{m.attachments.map((a) => <DocumentViewer key={a.id} fileId={a.id} name={a.name} mimeType={a.mimeType} label={a.name} />)}</div>
              </Card>
            ))}
            {t.status !== "closed" && (
              <Can permission={PERMISSIONS.supportManage}>
                <Card><CardContent className="space-y-3">
                  <Textarea rows={4} value={text} onChange={(e) => setText(e.target.value)} placeholder={internal ? "Internal note (not visible to requester)" : "Reply to requester…"} aria-label="Reply" />
                  <FileUpload purpose="attachment" value={files} onChange={setFiles} label="Attach files" />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="flex items-center gap-2 text-sm"><Checkbox checked={internal} onCheckedChange={(c) => setInternal(!!c)} /> Internal note</label>
                    <div className="flex gap-2">
                      {!internal && <Button variant="outline" disabled={text.trim().length < 2 || reply.isPending} onClick={() => reply.mutate({ id: t.id, body: { text: text.trim(), internal, attachmentIds: files.map((f) => f.id), status: "resolved" } }, { onSuccess: () => { setText(""); setFiles([]) } })}>Reply & resolve</Button>}
                      <Button disabled={text.trim().length < 2 || reply.isPending} onClick={() => reply.mutate({ id: t.id, body: { text: text.trim(), internal, attachmentIds: files.map((f) => f.id), status: internal ? undefined : "awaiting_reply" } }, { onSuccess: () => { setText(""); setFiles([]) } })}>{reply.isPending ? <Loader2 className="animate-spin" /> : <Send />} {internal ? "Add note" : "Send reply"}</Button>
                    </div>
                  </div>
                </CardContent></Card>
              </Can>
            )}
          </div>
        </>
      )}
    </QueryBoundary>
  )
}
