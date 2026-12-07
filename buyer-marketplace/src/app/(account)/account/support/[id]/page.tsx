"use client"

import { safeHref } from "@/lib/safe-url"
import { use, useState } from "react"
import { Loader2, Paperclip, Send } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Textarea } from "@/components/ui/textarea"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { QueryBoundary } from "@/components/common/states"
import { FileUpload } from "@/components/common/file-upload"
import { tickets, useReplyTicket } from "@/features/support/api"
import { dateTime, humanize } from "@/lib/format"
import { cn } from "@/lib/utils"
import type { FileRef } from "@/types/domain"

export default function TicketPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const q = tickets.useOne(id)
  const reply = useReplyTicket(id)
  const [text, setText] = useState("")
  const [files, setFiles] = useState<FileRef[]>([])

  return (
    <QueryBoundary query={q}>
      {(t) => (
        <>
          <PageHeader title={t.subject} description={<span className="flex flex-wrap items-center gap-2">{t.number} · {humanize(t.category)} · <StatusBadge status={t.status} /></span>} />
          <div className="mx-auto max-w-3xl space-y-4">
            {t.messages.map((m) => (
              <Card key={m.id} className={cn("gap-2 p-4", m.author.side === "admin" && "border-primary/30 bg-accent/30")}>
                <div className="flex items-center justify-between text-sm">
                  <p className="font-medium">{m.author.name} {m.author.side === "admin" && <span className="text-xs text-primary">· Marketplace support</span>}</p>
                  <p className="text-xs text-muted-foreground">{dateTime(m.createdAt)}</p>
                </div>
                <p className="whitespace-pre-wrap text-sm">{m.text}</p>
                {m.attachments.map((a) => <a key={a.id} href={safeHref(a.url) ?? "#"} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-primary hover:underline"><Paperclip className="size-3" /> {a.name}</a>)}
              </Card>
            ))}
            {t.status !== "closed" && (
              <Card>
                <CardContent className="space-y-3">
                  <Textarea rows={4} value={text} onChange={(e) => setText(e.target.value)} placeholder="Write a reply…" aria-label="Reply" />
                  <FileUpload purpose="attachment" value={files} onChange={setFiles} label="Attach files" />
                  <div className="flex justify-end">
                    <Button disabled={text.trim().length < 2 || reply.isPending} onClick={() => reply.mutate({ message: text.trim(), attachmentIds: files.map((f) => f.id) }, { onSuccess: () => { setText(""); setFiles([]) } })}>
                      {reply.isPending ? <Loader2 className="animate-spin" /> : <Send />} Send reply
                    </Button>
                  </div>
                </CardContent>
              </Card>
            )}
          </div>
        </>
      )}
    </QueryBoundary>
  )
}
