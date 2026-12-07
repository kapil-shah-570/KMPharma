"use client"

import { useState } from "react"
import { Ban, CheckCircle2, FilePlus2, Loader2, RotateCcw, XCircle } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { ConfirmDialog } from "@/components/common/confirm-dialog"
import { Can } from "@/components/common/can"
import { useOrgDecisions } from "@/features/admin/orgs"
import type { LicenseDocument, OrgStatus } from "@/types/domain"

function RequestDocs({ kind, id, options }: { kind: "companies" | "buyers"; id: string; options: string[] }) {
  const [open, setOpen] = useState(false)
  const [docs, setDocs] = useState<string[]>([])
  const [msg, setMsg] = useState("")
  const { requestDocuments } = useOrgDecisions(kind)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button variant="outline"><FilePlus2 /> Request documents</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Request additional documents</DialogTitle><DialogDescription>The application moves to “documents requested” until the organization responds.</DialogDescription></DialogHeader>
        <div className="space-y-3">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">{options.map((o) => <label key={o} className="flex items-center gap-2 text-sm"><Checkbox checked={docs.includes(o)} onCheckedChange={(c) => setDocs((d) => (c ? [...d, o] : d.filter((x) => x !== o)))} /> {o}</label>)}</div>
          <div className="space-y-1"><Label htmlFor="rm">Message</Label><Textarea id="rm" rows={4} value={msg} onChange={(e) => setMsg(e.target.value)} placeholder="Explain exactly what is missing or unclear…" /></div>
        </div>
        <DialogFooter><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button disabled={!docs.length || msg.trim().length < 10 || requestDocuments.isPending} onClick={() => requestDocuments.mutate({ id, body: { documents: docs, message: msg.trim() } }, { onSuccess: () => setOpen(false) })}>{requestDocuments.isPending && <Loader2 className="animate-spin" />} Send request</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function OrgDecisionBar({ kind, id, name, status, licenses, verifyPermission, suspendPermission, docOptions }: {
  kind: "companies" | "buyers"
  id: string
  name: string
  status: OrgStatus
  licenses: LicenseDocument[]
  verifyPermission: string
  suspendPermission: string
  docOptions: string[]
}) {
  const d = useOrgDecisions(kind)
  const reviewable = ["pending", "documents_requested", "rejected"].includes(status)
  const unverified = licenses.filter((l) => l.status !== "verified")
  const hasVerifiedPrimary = licenses.some((l) => l.status === "verified")
  return (
    <>
      {reviewable && (
        <Can permission={verifyPermission}>
          <RequestDocs kind={kind} id={id} options={docOptions} />
          <ConfirmDialog title={`Reject ${name}?`} description="The applicant is notified and may reapply with corrected information." destructive confirmLabel="Reject application" reasonLabel="Reason (shared with applicant)" onConfirm={(reason) => d.reject.mutateAsync({ id, body: { reason: reason! } })} trigger={<Button variant="outline"><XCircle /> Reject</Button>} />
          <ConfirmDialog
            title={`Approve ${name}?`}
            description={!hasVerifiedPrimary ? "At least one license must be independently verified before approval." : unverified.length ? `${unverified.length} document(s) are still unverified. They won't grant eligibility until verified.` : "All licenses are verified. The organization gains access according to its verified licenses."}
            confirmLabel="Approve"
            reasonLabel="Approval notes (internal)"
            reasonRequired={false}
            onConfirm={(notes) => d.approve.mutateAsync({ id, body: { notes } })}
            trigger={<Button disabled={!hasVerifiedPrimary} title={!hasVerifiedPrimary ? "Verify a license first" : undefined}><CheckCircle2 /> Approve</Button>}
          />
        </Can>
      )}
      {(status === "verified" || status === "expired") && (
        <Can permission={suspendPermission}>
          <ConfirmDialog title={`Suspend ${name}?`} description={kind === "companies" ? "Listings are hidden, open orders are frozen for review, and all user sessions are revoked." : "Purchasing is blocked and all user sessions are revoked. Open orders continue to be fulfilled unless held."} destructive confirmLabel="Suspend" reasonLabel="Reason (recorded and shared)" onConfirm={(reason) => d.suspend.mutateAsync({ id, body: { reason: reason! } })} trigger={<Button variant="destructive"><Ban /> Suspend</Button>} />
        </Can>
      )}
      {status === "suspended" && (
        <Can permission={suspendPermission}>
          <ConfirmDialog title={`Reactivate ${name}?`} confirmLabel="Reactivate" reasonLabel="Reason" onConfirm={(reason) => d.reactivate.mutateAsync({ id, body: { reason: reason! } })} trigger={<Button><RotateCcw /> Reactivate</Button>} />
        </Can>
      )}
    </>
  )
}
