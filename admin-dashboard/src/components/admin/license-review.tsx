"use client"

import { useState } from "react"
import { differenceInDays, parseISO } from "date-fns"
import { CheckCircle2, FileText, Loader2, XCircle } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { ConfirmDialog } from "@/components/common/confirm-dialog"
import { StatusBadge } from "@/components/common/status-badge"
import { Can } from "@/components/common/can"
import { useLicenseDecision, type VerifyLicenseInput } from "@/features/admin/shared"
import { date, dateTime, humanize } from "@/lib/format"
import type { LicenseDocument } from "@/types/domain"
import { DocumentViewer } from "./document-viewer"

const METHODS = [
  { value: "registry_lookup", label: "Checked against official registry (e.g. DDA / DoI database)" },
  { value: "issuer_confirmation", label: "Confirmed directly with issuing authority" },
  { value: "manual_inspection", label: "Physical inspection / original sighted" },
] as const

function VerifyDialog({ l }: { l: LicenseDocument }) {
  const [open, setOpen] = useState(false)
  const [v, setV] = useState<VerifyLicenseInput>({ method: "registry_lookup", reference: "", confirmedExpiry: l.expiresAt?.slice(0, 10), notes: "" })
  const [ack, setAck] = useState(false)
  const { verify } = useLicenseDecision()
  const valid = v.reference.trim().length >= 3 && ack
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button size="sm"><CheckCircle2 /> Verify</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Verify {humanize(l.type)} {l.number}</DialogTitle>
          <DialogDescription>An uploaded file is not proof of validity. Record how you independently confirmed this license.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1"><Label>Verification method</Label>
            <Select value={v.method} onValueChange={(m) => setV({ ...v, method: m as VerifyLicenseInput["method"] })}><SelectTrigger className="w-full"><SelectValue /></SelectTrigger><SelectContent>{METHODS.map((m) => <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>)}</SelectContent></Select>
          </div>
          <div className="space-y-1"><Label htmlFor="ref">Evidence reference<span className="text-destructive">*</span></Label><Input id="ref" value={v.reference} onChange={(e) => setV({ ...v, reference: e.target.value })} placeholder="Registry record ID, letter ref., inspection report no." /></div>
          <div className="space-y-1"><Label htmlFor="exp">Confirmed expiry date</Label><Input id="exp" type="date" value={v.confirmedExpiry ?? ""} onChange={(e) => setV({ ...v, confirmedExpiry: e.target.value })} /></div>
          <div className="space-y-1"><Label htmlFor="nt">Notes</Label><Textarea id="nt" rows={2} value={v.notes} onChange={(e) => setV({ ...v, notes: e.target.value })} /></div>
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={ack} onChange={(e) => setAck(e.target.checked)} /> I confirm the license number, holder name, scope and validity match the independent source.</label>
        </div>
        <DialogFooter><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button disabled={!valid || verify.isPending} onClick={() => verify.mutate({ id: l.id, body: { ...v, reference: v.reference.trim() } }, { onSuccess: () => setOpen(false) })}>{verify.isPending && <Loader2 className="animate-spin" />} Record verification</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function LicenseReviewCard({ l, permission }: { l: LicenseDocument; permission: string }) {
  const { reject } = useLicenseDecision()
  const days = l.expiresAt ? differenceInDays(parseISO(l.expiresAt), new Date()) : null
  return (
    <div className="flex flex-col gap-3 rounded-lg border p-4 md:flex-row md:items-start">
      <FileText className="hidden size-5 shrink-0 text-primary md:block" />
      <div className="min-w-0 flex-1 space-y-1 text-sm">
        <p className="flex flex-wrap items-center gap-2 font-medium">{humanize(l.type)} · {l.number} <StatusBadge status={l.status} /></p>
        <p className="text-muted-foreground">{l.issuedBy ?? "Issuer not stated"} · issued {date(l.issuedAt)} · expires {date(l.expiresAt)}{days !== null && days <= 30 && <span className={days < 0 ? " text-destructive" : " text-amber-700"}> ({days < 0 ? "expired" : `${days}d left`})</span>}</p>
        <p className="text-xs text-muted-foreground">Submitted {dateTime(l.submittedAt)}</p>
        {l.verification && <p className="text-xs text-emerald-700">Verified by {l.verification.verifiedBy.name} via {humanize(l.verification.method)} (ref {l.verification.reference}) on {date(l.verification.verifiedAt)}</p>}
        {l.rejectionReason && <p className="text-xs text-destructive">Rejected: {l.rejectionReason}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <DocumentViewer fileId={l.fileId} name={l.fileName} mimeType={l.mimeType} />
        {l.status === "pending" && (
          <Can permission={permission}>
            <ConfirmDialog title="Reject license?" description="The organization is notified with your reason and can upload a corrected document." destructive confirmLabel="Reject" reasonLabel="Reason" onConfirm={(reason) => reject.mutateAsync({ id: l.id, body: { reason: reason! } })} trigger={<Button size="sm" variant="outline"><XCircle /> Reject</Button>} />
            <VerifyDialog l={l} />
          </Can>
        )}
      </div>
    </div>
  )
}
