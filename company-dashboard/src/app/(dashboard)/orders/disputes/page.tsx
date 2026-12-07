"use client"

import { Suspense, useState } from "react"
import Link from "next/link"
import { Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { Can } from "@/components/common/can"
import { DataTable } from "@/components/data-table/data-table"
import { DataToolbar, opts } from "@/components/data-table/toolbar"
import { disputes } from "@/features/orders/api"
import { useListParams } from "@/hooks/use-list-params"
import { dateTime } from "@/lib/format"
import { PERMISSIONS } from "@/lib/permissions"
import type { Dispute } from "@/types/domain"

function RespondDialog({ d }: { d: Dispute }) {
  const [open, setOpen] = useState(false)
  const [message, setMessage] = useState("")
  const [resolution, setResolution] = useState("")
  const respond = disputes.useAction<{ message: string; proposedResolution?: string }>("respond", { success: "Response sent", onSuccess: () => { setOpen(false); setMessage(""); setResolution("") } })
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button size="sm">Respond</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{d.subject}</DialogTitle>
          <DialogDescription className="whitespace-pre-line">{d.description}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-2"><Label htmlFor="dmsg">Your response</Label><Textarea id="dmsg" rows={4} value={message} onChange={(e) => setMessage(e.target.value)} /></div>
          <div className="space-y-2"><Label htmlFor="dres">Proposed resolution (optional)</Label><Textarea id="dres" rows={2} placeholder="e.g. Full refund of damaged units, replacement shipment…" value={resolution} onChange={(e) => setResolution(e.target.value)} /></div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
          <Button disabled={message.trim().length < 5 || respond.isPending} onClick={() => respond.mutate({ id: d.id, body: { message: message.trim(), proposedResolution: resolution.trim() || undefined } })}>
            {respond.isPending && <Loader2 className="animate-spin" />} Send
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function Disputes() {
  const { params, setParams } = useListParams({ sort: "-createdAt" })
  const list = disputes.useList(params)
  return (
    <>
      <PageHeader title="Disputes" description="Respond to buyer disputes. Unresolved disputes escalate to marketplace admin." />
      <DataToolbar params={params} setParams={setParams} searchPlaceholder="Search dispute or order…" filters={[{ key: "status", label: "Status", options: opts(["open", "under_review", "resolved", "escalated", "closed"]) }]} />
      <DataTable
        query={list}
        params={params}
        setParams={setParams}
        columns={[
          { key: "n", header: "Dispute", cell: (d) => <div><p className="font-medium">{d.number}</p><p className="text-xs text-muted-foreground">{dateTime(d.createdAt)}</p></div> },
          { key: "o", header: "Order", cell: (d) => <Link href={`/orders/${d.order.id}`} className="hover:underline">{d.order.number}</Link> },
          { key: "b", header: "Buyer", hideOnMobile: true, cell: (d) => d.buyer.name },
          { key: "s", header: "Subject", cell: (d) => <div className="max-w-72"><p className="truncate">{d.subject}</p>{d.resolution && <p className="truncate text-xs text-emerald-700">Resolution: {d.resolution}</p>}</div> },
          { key: "st", header: "Status", cell: (d) => <StatusBadge status={d.status} /> },
          { key: "a", header: <span className="sr-only">Actions</span>, align: "right", cell: (d) => ["open", "under_review"].includes(d.status) && <Can permission={PERMISSIONS.ordersWrite}><RespondDialog d={d} /></Can> },
        ]}
        empty={{ title: "No disputes", description: "Great — no open disputes." }}
      />
    </>
  )
}

export default function DisputesPage() {
  return <Suspense><Disputes /></Suspense>
}
