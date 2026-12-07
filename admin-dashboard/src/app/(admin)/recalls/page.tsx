"use client"

import { Suspense, useState } from "react"
import Link from "next/link"
import { Loader2, ShieldAlert } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Progress } from "@/components/ui/progress"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { Can } from "@/components/common/can"
import { DataTable } from "@/components/data-table/data-table"
import { DataToolbar, opts } from "@/components/data-table/toolbar"
import { AsyncCombobox } from "@/components/shared/async-combobox"
import { recalls } from "@/features/admin/logistics"
import { useListParams } from "@/hooks/use-list-params"
import { date, humanize, num } from "@/lib/format"
import { PERMISSIONS } from "@/lib/permissions"
import type { AdminProduct, Recall } from "@/types/domain"

function InitiateRecall() {
  const [open, setOpen] = useState(false)
  const [product, setProduct] = useState<AdminProduct>()
  const [batches, setBatches] = useState("")
  const [severity, setSeverity] = useState<Recall["severity"]>("class_ii")
  const [reason, setReason] = useState("")
  const [instr, setInstr] = useState("Immediately stop sale and dispensing. Segregate and label affected stock as QUARANTINED. Await collection instructions.")
  const create = recalls.useCreate({ success: "Recall initiated; affected stock blocked marketplace-wide", onSuccess: () => setOpen(false) })
  const list = batches.split(/[,\s]+/).map((b) => b.trim()).filter(Boolean)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button variant="destructive"><ShieldAlert /> Platform recall</Button></DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader><DialogTitle>Initiate platform recall</DialogTitle><DialogDescription>Use for regulator-ordered recalls or where the seller is unresponsive. Requires MFA confirmation.</DialogDescription></DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1"><Label>Product</Label><AsyncCombobox<AdminProduct> endpoint="/admin/products" value={product?.id} onChange={(_id, o) => setProduct(o?.raw)} toOption={(p) => ({ value: p.id, label: p.name, hint: p.company.name, raw: p })} /></div>
          <div className="space-y-1"><Label htmlFor="bn">Batch numbers (comma separated)</Label><Input id="bn" value={batches} onChange={(e) => setBatches(e.target.value)} /></div>
          <div className="space-y-1"><Label>Class</Label><Select value={severity} onValueChange={(v) => setSeverity(v as Recall["severity"])}><SelectTrigger className="w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="class_i">Class I — serious health risk</SelectItem><SelectItem value="class_ii">Class II — temporary/reversible</SelectItem><SelectItem value="class_iii">Class III — unlikely harm</SelectItem></SelectContent></Select></div>
          <div className="space-y-1"><Label htmlFor="rr">Reason</Label><Textarea id="rr" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} /></div>
          <div className="space-y-1"><Label htmlFor="qi">Quarantine instructions to buyers</Label><Textarea id="qi" rows={3} value={instr} onChange={(e) => setInstr(e.target.value)} /></div>
        </div>
        <DialogFooter><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button variant="destructive" disabled={!product || !list.length || reason.length < 10 || instr.length < 10 || create.isPending} onClick={() => product && create.mutate({ companyId: product.company.id, productId: product.id, batchNumbers: list, severity, reason, quarantineInstructions: instr })}>{create.isPending && <Loader2 className="animate-spin" />} Initiate recall</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function Recalls() {
  const { params, setParams } = useListParams({ sort: "-initiatedAt" })
  const list = recalls.useList(params)
  return (
    <>
      <DataToolbar params={params} setParams={setParams} searchPlaceholder="Recall, product, batch, company…" filters={[{ key: "status", label: "Status", options: opts(["initiated", "notifying", "in_progress", "completed", "closed"]) }, { key: "severity", label: "Class", options: opts(["class_i", "class_ii", "class_iii"]) }, { key: "initiatedBy", label: "Initiated by", options: opts(["seller", "platform", "regulator"]) }]} />
      <DataTable query={list} params={params} setParams={setParams} rowHref={(r) => `/recalls/${r.id}`} columns={[
        { key: "n", header: "Recall", cell: (r) => <div><Link href={`/recalls/${r.id}`} className="font-medium hover:underline">{r.number}</Link><p className="text-xs text-muted-foreground">{date(r.initiatedAt)} · by {r.initiatedBy}</p></div> },
        { key: "p", header: "Product / batches", cell: (r) => <div><p>{r.product.name}</p><p className="font-mono text-xs text-muted-foreground">{r.batchNumbers.join(", ")}</p></div> },
        { key: "c", header: "Company", hideOnMobile: true, cell: (r) => r.company.name },
        { key: "sv", header: "Class", cell: (r) => <StatusBadge tone={r.severity === "class_i" ? "danger" : "warning"} label={humanize(r.severity).replace("Class i", "Class I")} /> },
        { key: "nt", header: "Buyers notified / ack.", hideOnMobile: true, cell: (r) => <div className="min-w-32"><Progress value={r.affectedBuyers ? (r.acknowledged / r.affectedBuyers) * 100 : 0} className="h-1.5" /><p className="mt-1 text-xs tabular-nums">{num(r.notified)} / {num(r.acknowledged)} of {num(r.affectedBuyers)}</p></div> },
        { key: "q", header: "Recovered", align: "right", cell: (r) => `${num(r.returnedQty)} / ${num(r.totalQty)}` },
        { key: "s", header: "Status", cell: (r) => <StatusBadge status={r.status} /> },
      ]} empty={{ title: "No recalls" }} />
    </>
  )
}

export default function RecallsPage() { return <><PageHeader title="Product recalls" description="Seller-, platform- and regulator-initiated recalls with buyer notification and recovery tracking." actions={<Can permission={PERMISSIONS.recallsManage}><InitiateRecall /></Can>} /><Suspense><Recalls /></Suspense></> }
