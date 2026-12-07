"use client"

import { Suspense, useState } from "react"
import Link from "next/link"
import { toast } from "sonner"
import { Banknote, Check, Download, Loader2, Plus } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { ConfirmDialog } from "@/components/common/confirm-dialog"
import { Can } from "@/components/common/can"
import { FileUpload } from "@/components/common/file-upload"
import { DataTable } from "@/components/data-table/data-table"
import { DataToolbar, opts } from "@/components/data-table/toolbar"
import { ExportButton } from "@/components/data-table/export-button"
import { downloadSettlementStatement, settlements } from "@/features/admin/finance"
import { useListParams } from "@/hooks/use-list-params"
import { errorMessage } from "@/lib/api/errors"
import { date, money } from "@/lib/format"
import { PERMISSIONS } from "@/lib/permissions"
import { useAuthStore } from "@/stores/auth-store"
import type { FileRef, Settlement } from "@/types/domain"

function Generate() {
  const [open, setOpen] = useState(false)
  const [start, setStart] = useState("")
  const [end, setEnd] = useState("")
  const gen = settlements.useCollectionAction<{ periodStart: string; periodEnd: string }, { created: number }>("generate", { success: "Settlement drafts generated", invalidate: ["finance-balances"] })
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button><Plus /> Generate settlements</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Generate settlement run</DialogTitle><DialogDescription>Creates a draft settlement per seller from delivered, past-hold-period orders in the period, applying the commission rule version in force at each transaction.</DialogDescription></DialogHeader>
        <div className="grid grid-cols-2 gap-3"><div className="space-y-1"><Label htmlFor="ps">From</Label><Input id="ps" type="date" value={start} onChange={(e) => setStart(e.target.value)} /></div><div className="space-y-1"><Label htmlFor="pe">To</Label><Input id="pe" type="date" value={end} onChange={(e) => setEnd(e.target.value)} /></div></div>
        <DialogFooter><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button disabled={!start || !end || end < start || gen.isPending} onClick={() => gen.mutate({ periodStart: start, periodEnd: end }, { onSuccess: () => setOpen(false) })}>{gen.isPending && <Loader2 className="animate-spin" />} Generate</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function RecordTransfer({ s }: { s: Settlement }) {
  const [open, setOpen] = useState(false)
  const [bank, setBank] = useState("")
  const [ref, setRef] = useState("")
  const [amount, setAmount] = useState(s.netPayout)
  const [at, setAt] = useState("")
  const [proof, setProof] = useState<FileRef[]>([])
  const rec = settlements.useAction<{ bank: string; reference: string; amount: number; transferredAt: string; proofFileId: string }>("record-transfer", { success: "Bank transfer recorded; settlement marked paid", invalidate: ["finance-balances"] })
  const valid = bank && ref.length >= 4 && at && proof.length && Math.abs(amount - s.netPayout) < 0.01
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button size="sm"><Banknote /> Record transfer</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Record bank transfer — {s.number}</DialogTitle><DialogDescription>Amount must equal the approved net payout ({money(s.netPayout)}). Differences must go through an adjustment.</DialogDescription></DialogHeader>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1"><Label htmlFor="bk">Bank</Label><Input id="bk" value={bank} onChange={(e) => setBank(e.target.value)} /></div>
          <div className="space-y-1"><Label htmlFor="rf">Transfer reference / UTR</Label><Input id="rf" value={ref} onChange={(e) => setRef(e.target.value)} /></div>
          <div className="space-y-1"><Label htmlFor="am">Amount</Label><Input id="am" type="number" value={amount} onChange={(e) => setAmount(Number(e.target.value))} /></div>
          <div className="space-y-1"><Label htmlFor="at">Transferred on</Label><Input id="at" type="date" value={at} onChange={(e) => setAt(e.target.value)} /></div>
        </div>
        <FileUpload purpose="attachment" multiple={false} accept=".pdf,image/*" value={proof} onChange={setProof} label="Upload bank advice / proof" />
        <DialogFooter><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button disabled={!valid || rec.isPending} onClick={() => rec.mutate({ id: s.id, body: { bank, reference: ref, amount, transferredAt: at, proofFileId: proof[0].id } }, { onSuccess: () => setOpen(false) })}>{rec.isPending && <Loader2 className="animate-spin" />} Record</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function Settlements() {
  const { params, setParams } = useListParams({ sort: "-createdAt" })
  const list = settlements.useList(params)
  const me = useAuthStore((s) => s.user?.id)
  const submit = settlements.useAction("submit", { success: "Submitted for approval" })
  const approve = settlements.useAction<{ comment?: string }>("approve", { success: "Settlement approved" })
  const reject = settlements.useAction<{ comment: string }>("reject", { success: "Returned to draft" })
  const hold = settlements.useAction<{ reason: string }>("hold", { success: "Settlement on hold" })
  return (
    <>
      <DataToolbar params={params} setParams={setParams} searchPlaceholder="Settlement or seller…" filters={[{ key: "status", label: "Status", options: opts(["draft", "pending_approval", "approved", "processing", "paid", "on_hold", "failed"]) }]} dateFilter={{ label: "Period" }}>
        <ExportButton onExport={(f) => settlements.exportFile(params, f)} />
      </DataToolbar>
      <DataTable query={list} params={params} setParams={setParams} columns={[
        { key: "n", header: "Settlement", cell: (s) => <div><p className="font-medium">{s.number}</p><p className="text-xs text-muted-foreground">{date(s.periodStart)} – {date(s.periodEnd)}</p></div> },
        { key: "s", header: "Seller", cell: (s) => <Link href={`/companies/${s.seller.id}`} className="hover:underline">{s.seller.name}</Link> },
        { key: "g", header: "Gross", align: "right", hideOnMobile: true, cell: (s) => money(s.gross) },
        { key: "c", header: "Commission + fees", align: "right", hideOnMobile: true, cell: (s) => money(s.commission + s.fees) },
        { key: "r", header: "Refunds / adj.", align: "right", hideOnMobile: true, cell: (s) => `${money(s.refunds)} / ${money(s.adjustments)}` },
        { key: "net", header: "Net payout", align: "right", cell: (s) => <b className="tabular-nums">{money(s.netPayout)}</b> },
        { key: "st", header: "Status", cell: (s) => <div><StatusBadge status={s.status} />{s.bankTransfer && <p className="mt-0.5 font-mono text-[11px] text-muted-foreground">{s.bankTransfer.reference}</p>}{s.preparedBy && <p className="mt-0.5 text-[11px] text-muted-foreground">Prepared by {s.preparedBy.name}</p>}{s.status === "on_hold" && s.holdReason && <p className="mt-0.5 text-[11px] text-amber-700 dark:text-amber-400">{s.holdReason}</p>}</div> },
        { key: "x", header: <span className="sr-only">Actions</span>, align: "right", cell: (s) => {
          const prepared = s.approvals.length === 0
          const isPreparer = !!me && s.preparedBy?.id === me
          return (
            <div className="flex justify-end gap-1">
              <Button size="icon" variant="ghost" aria-label="Download statement" onClick={() => downloadSettlementStatement(s.id, s.number).catch((e) => toast.error(errorMessage(e)))}><Download /></Button>
              <Can permission={PERMISSIONS.financeManage}>{s.status === "draft" && <Button size="sm" variant="outline" onClick={() => submit.mutate({ id: s.id })}>Submit</Button>}</Can>
              <Can permission={PERMISSIONS.settlementsApprove}>
                {s.status === "pending_approval" && prepared && isPreparer && (
                  <span className="self-center text-xs text-muted-foreground" title="Maker-checker: another administrator must approve">Prepared by you</span>
                )}
                {s.status === "pending_approval" && prepared && !isPreparer && (
                  <>
                    <ConfirmDialog title="Return to draft?" confirmLabel="Return" reasonLabel="Comment" onConfirm={(c) => reject.mutateAsync({ id: s.id, body: { comment: c! } })} trigger={<Button size="sm" variant="ghost">Return</Button>} />
                    <ConfirmDialog title={`Approve payout of ${money(s.netPayout)}?`} description="Maker-checker: you cannot approve a settlement you prepared. Requires MFA." confirmLabel="Approve" reasonLabel="Comment" reasonRequired={false} onConfirm={(c) => approve.mutateAsync({ id: s.id, body: { comment: c } })} trigger={<Button size="sm" disabled={!me}><Check /> Approve</Button>} />
                  </>
                )}
                {s.status === "approved" && <RecordTransfer s={s} />}
                {["draft", "pending_approval", "approved"].includes(s.status) && <ConfirmDialog title="Hold settlement?" destructive confirmLabel="Hold" reasonLabel="Reason" onConfirm={(r) => hold.mutateAsync({ id: s.id, body: { reason: r! } })} trigger={<Button size="sm" variant="ghost">Hold</Button>} />}
              </Can>
            </div>
          )
        } },
      ]} empty={{ title: "No settlements" }} />
    </>
  )
}

export default function SettlementsPage() { return <><PageHeader title="Settlements & payouts" description="Generate, approve (maker-checker) and record seller payouts." actions={<Can permission={PERMISSIONS.financeManage}><Generate /></Can>} /><Suspense><Settlements /></Suspense></> }
