"use client"

import { use, useState } from "react"
import Link from "next/link"
import { Loader2, Send } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Textarea } from "@/components/ui/textarea"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { QueryBoundary } from "@/components/common/states"
import { disputes } from "@/features/orders/api"
import { dateTime } from "@/lib/format"
import { cn } from "@/lib/utils"

export default function DisputePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const q = disputes.useOne(id)
  const reply = disputes.useAction<{ message: string }>("messages", { success: "Message sent" })
  const escalate = disputes.useAction("escalate", { success: "Escalated to marketplace admin" })
  const accept = disputes.useAction("accept-resolution", { success: "Resolution accepted" })
  const [text, setText] = useState("")
  return (
    <QueryBoundary query={q}>
      {(d) => (
        <>
          <PageHeader title={d.subject} description={<span className="flex flex-wrap items-center gap-2">{d.number} · Order <Link href={`/account/orders/${d.order.id}`} className="hover:underline">{d.order.number}</Link> · {d.supplier.name} <StatusBadge status={d.status} /></span>}
            actions={<>{d.status === "open" && <Button variant="outline" onClick={() => escalate.mutate({ id: d.id })}>Escalate to marketplace</Button>}{d.resolution && d.status === "under_review" && <Button onClick={() => accept.mutate({ id: d.id })}>Accept resolution</Button>}</>} />
          <div className="mx-auto max-w-3xl space-y-3">
            <Card className="p-4 text-sm"><p className="whitespace-pre-wrap">{d.description}</p></Card>
            {d.resolution && <Card className="border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900"><b>Proposed resolution:</b> {d.resolution}</Card>}
            {d.messages.map((m) => (
              <Card key={m.id} className={cn("gap-1 p-4 text-sm", m.side === "buyer" ? "ml-8 bg-accent/40" : m.side === "admin" ? "border-primary/30" : "mr-8")}>
                <p className="text-xs font-medium">{m.author} <span className="text-muted-foreground">({m.side === "admin" ? "Marketplace" : m.side})</span> · {dateTime(m.createdAt)}</p>
                <p className="whitespace-pre-wrap">{m.message}</p>
              </Card>
            ))}
            {!["resolved", "closed"].includes(d.status) && (
              <Card><CardContent className="space-y-2">
                <Textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} aria-label="Reply" placeholder="Add information or respond…" />
                <div className="flex justify-end"><Button disabled={text.trim().length < 2 || reply.isPending} onClick={() => reply.mutate({ id: d.id, body: { message: text.trim() } }, { onSuccess: () => setText("") })}>{reply.isPending ? <Loader2 className="animate-spin" /> : <Send />} Send</Button></div>
              </CardContent></Card>
            )}
          </div>
        </>
      )}
    </QueryBoundary>
  )
}
