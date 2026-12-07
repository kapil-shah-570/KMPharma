"use client"

import { Suspense, useState } from "react"
import { Loader2, Plus } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { ConfirmDialog } from "@/components/common/confirm-dialog"
import { Can } from "@/components/common/can"
import { DataTable } from "@/components/data-table/data-table"
import { DataToolbar, opts } from "@/components/data-table/toolbar"
import { AsyncCombobox } from "@/components/shared/async-combobox"
import { adjustments } from "@/features/admin/finance"
import { useListParams } from "@/hooks/use-list-params"
import { dateTime, humanize, money } from "@/lib/format"
import { PERMISSIONS } from "@/lib/permissions"
import { useAuthStore } from "@/stores/auth-store"
import type { Adjustment } from "@/types/domain"

const TARGETS: Record<Adjustment["target"]["type"], string> = { settlement: "/admin/finance/settlements", payment: "/admin/finance/transactions", invoice: "/admin/finance/invoices", seller_balance: "/admin/finance/balances" }

function NewAdjustment() {
  const [open, setOpen] = useState(false)
  const [type, setType] = useState<Adjustment["target"]["type"]>("seller_balance")
  const [targetId, setTargetId] = useState("")
  const [amount, setAmount] = useState<number | "">("")
  const [direction, setDirection] = useState<"credit" | "debit">("credit")
  const [reason, setReason] = useState("")
  const create = adjustments.useCreate({ success: "Adjustment created and sent for approval", onSuccess: () => setOpen(false) })
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button><Plus /> New adjustment</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Financial adjustment</DialogTitle><DialogDescription>Posted records are never edited. An adjustment creates a new, linked, auditable entry once approved by a second administrator.</DialogDescription></DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1"><Label>Applies to</Label><Select value={type} onValueChange={(v) => { setType(v as typeof type); setTargetId("") }}><SelectTrigger className="w-full"><SelectValue /></SelectTrigger><SelectContent>{Object.keys(TARGETS).map((k) => <SelectItem key={k} value={k}>{humanize(k)}</SelectItem>)}</SelectContent></Select></div>
          <AsyncCombobox<{ id: string; number?: string; reference?: string; seller?: { name: string } }> key={type} endpoint={TARGETS[type]} value={targetId} onChange={setTargetId} placeholder="Find record…" toOption={(r) => ({ value: r.id, label: r.number ?? r.reference ?? r.seller?.name ?? r.id, hint: r.seller?.name })} />
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1"><Label htmlFor="aa">Amount</Label><Input id="aa" type="number" min={0.01} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value === "" ? "" : Number(e.target.value))} /></div>
            <RadioGroup value={direction} onValueChange={(v) => setDirection(v as typeof direction)} className="pt-6"><label className="flex items-center gap-2 text-sm"><RadioGroupItem value="credit" /> Credit seller</label><label className="flex items-center gap-2 text-sm"><RadioGroupItem value="debit" /> Debit seller</label></RadioGroup>
          </div>
          <div className="space-y-1"><Label htmlFor="ar">Reason & supporting reference</Label><Textarea id="ar" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} /></div>
        </div>
        <DialogFooter><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button disabled={!targetId || !amount || amount <= 0 || reason.trim().length < 15 || create.isPending} onClick={() => create.mutate({ target: { type, id: targetId }, amount: Number(amount), direction, reason: reason.trim() })}>{create.isPending && <Loader2 className="animate-spin" />} Submit for approval</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function Adjustments() {
  const { params, setParams } = useListParams({ sort: "-createdAt" })
  const list = adjustments.useList(params)
  const me = useAuthStore((s) => s.user?.id)
  const approve = adjustments.useAction<{ comment?: string }>("approve", { success: "Adjustment approved and posted", invalidate: ["finance-balances", "finance-settlements"] })
  const reject = adjustments.useAction<{ comment: string }>("reject", { success: "Adjustment rejected" })
  return (
    <>
      <DataToolbar params={params} setParams={setParams} searchPlaceholder="Adjustment or target…" filters={[{ key: "status", label: "Status", options: opts(["pending_approval", "approved", "rejected", "posted"]) }]} />
      <DataTable query={list} params={params} setParams={setParams} columns={[
        { key: "n", header: "Adjustment", cell: (a) => <div><p className="font-medium">{a.number}</p><p className="text-xs text-muted-foreground">{dateTime(a.createdAt)} · {a.createdBy.name}</p></div> },
        { key: "t", header: "Target", cell: (a) => <span className="text-sm">{humanize(a.target.type)} · {a.target.label}</span> },
        { key: "a", header: "Amount", align: "right", cell: (a) => <b className={a.direction === "debit" ? "text-destructive" : "text-emerald-700"}>{a.direction === "debit" ? "−" : "+"}{money(a.amount)}</b> },
        { key: "r", header: "Reason", hideOnMobile: true, cell: (a) => <span className="line-clamp-2 max-w-72 text-sm">{a.reason}</span> },
        { key: "s", header: "Status", cell: (a) => <div><StatusBadge status={a.status} />{a.approvedBy && <p className="mt-0.5 text-xs text-muted-foreground">by {a.approvedBy.name}</p>}</div> },
        { key: "x", header: <span className="sr-only">Actions</span>, align: "right", cell: (a) => a.status === "pending_approval" && a.createdBy.id !== me && (
          <Can permission={PERMISSIONS.settlementsApprove}>
            <div className="flex justify-end gap-1">
              <ConfirmDialog title="Reject adjustment?" destructive confirmLabel="Reject" reasonLabel="Comment" onConfirm={(c) => reject.mutateAsync({ id: a.id, body: { comment: c! } })} trigger={<Button size="sm" variant="ghost">Reject</Button>} />
              <ConfirmDialog title={`Approve ${a.direction} of ${money(a.amount)}?`} description="Posts a new ledger entry. Requires MFA." confirmLabel="Approve & post" reasonLabel="Comment" reasonRequired={false} onConfirm={(c) => approve.mutateAsync({ id: a.id, body: { comment: c } })} trigger={<Button size="sm">Approve</Button>} />
            </div>
          </Can>
        ) },
      ]} empty={{ title: "No adjustments" }} />
    </>
  )
}

export default function AdjustmentsPage() { return <><PageHeader title="Adjustments" description="The only way to correct completed financial records: maker-checker approved, linked and audited." actions={<Can permission={PERMISSIONS.financeManage}><NewAdjustment /></Can>} /><Suspense><Adjustments /></Suspense></> }
