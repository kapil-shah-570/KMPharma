"use client"

import { Suspense, useState } from "react"
import { Loader2, Plus } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Progress } from "@/components/ui/progress"
import { Textarea } from "@/components/ui/textarea"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { Can } from "@/components/common/can"
import { DataTable } from "@/components/data-table/data-table"
import { AsyncCombobox } from "@/components/shared/async-combobox"
import { creditAccounts } from "@/features/finance/api"
import { date, money } from "@/lib/format"
import { PERMISSIONS } from "@/lib/permissions"
import type { Supplier } from "@/types/domain"

function RequestCredit() {
  const [open, setOpen] = useState(false)
  const [supplierId, setSupplierId] = useState("")
  const [limit, setLimit] = useState(100000)
  const [days, setDays] = useState(30)
  const [notes, setNotes] = useState("")
  const create = creditAccounts.useCreate({ success: "Credit request sent to the supplier", onSuccess: () => setOpen(false) })
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button><Plus /> Request credit</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Request supplier credit</DialogTitle><DialogDescription>The supplier reviews your purchase history and may approve a limit and payment period.</DialogDescription></DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1"><Label>Supplier</Label><AsyncCombobox<Supplier> endpoint="/marketplace/suppliers" value={supplierId} onChange={setSupplierId} placeholder="Select supplier…" toOption={(s) => ({ value: s.id, label: s.name })} /></div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1"><Label htmlFor="cl">Requested limit</Label><Input id="cl" type="number" min={1000} value={limit} onChange={(e) => setLimit(Number(e.target.value))} /></div>
            <div className="space-y-1"><Label htmlFor="cd">Credit days</Label><Input id="cd" type="number" min={7} max={120} value={days} onChange={(e) => setDays(Number(e.target.value))} /></div>
          </div>
          <div className="space-y-1"><Label htmlFor="cn">Notes</Label><Textarea id="cn" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
        </div>
        <DialogFooter><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button disabled={!supplierId || limit <= 0 || create.isPending} onClick={() => create.mutate({ supplierId, requestedLimit: limit, requestedDays: days, notes: notes || undefined })}>{create.isPending && <Loader2 className="animate-spin" />} Send request</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function Credit() {
  const list = creditAccounts.useList({ limit: 100 })
  return (
    <DataTable query={list} columns={[
      { key: "s", header: "Supplier", cell: (c) => <span className="font-medium">{c.supplier.name}</span> },
      { key: "l", header: "Limit", align: "right", cell: (c) => money(c.limit) },
      { key: "u", header: "Utilization", cell: (c) => <div className="min-w-36"><Progress value={c.limit ? (c.used / c.limit) * 100 : 0} className="h-1.5" /><p className="mt-1 text-xs tabular-nums text-muted-foreground">{money(c.used)} used · {money(c.available)} left</p></div> },
      { key: "d", header: "Terms", cell: (c) => `${c.creditDays} days` },
      { key: "o", header: "Overdue", align: "right", cell: (c) => <span className={c.overdueAmount > 0 ? "font-medium text-destructive" : ""}>{money(c.overdueAmount)}</span> },
      { key: "n", header: "Next due", hideOnMobile: true, cell: (c) => date(c.nextDueAt) },
      { key: "st", header: "Status", cell: (c) => <StatusBadge status={c.status} /> },
    ]} empty={{ title: "No credit accounts", description: "Request credit from suppliers you buy from regularly." }} />
  )
}

export default function CreditPage() {
  return <><PageHeader title="Credit accounts" description="Supplier-approved credit limits and payment terms." actions={<Can permission={PERMISSIONS.financeWrite}><RequestCredit /></Can>} /><Suspense><Credit /></Suspense></>
}
