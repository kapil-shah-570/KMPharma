"use client"

import { Suspense, useState } from "react"
import { Loader2, Plus } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Textarea } from "@/components/ui/textarea"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { Can } from "@/components/common/can"
import { FileUpload } from "@/components/common/file-upload"
import { DataTable } from "@/components/data-table/data-table"
import { reconRuns, useReconItems, useResolveReconItem } from "@/features/admin/finance"
import { useListParams } from "@/hooks/use-list-params"
import { date, dateTime, humanize, money, num } from "@/lib/format"
import { PERMISSIONS } from "@/lib/permissions"
import type { FileRef, ReconciliationItem, ReconciliationRun } from "@/types/domain"

function NewRun() {
  const [open, setOpen] = useState(false)
  const [gateway, setGateway] = useState("esewa")
  const [s, setS] = useState("")
  const [e, setE] = useState("")
  const [file, setFile] = useState<FileRef[]>([])
  const create = reconRuns.useCreate({ success: "Reconciliation started", onSuccess: () => setOpen(false) })
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button><Plus /> New reconciliation</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Reconcile gateway statement</DialogTitle><DialogDescription>Upload the settlement report exported from the gateway; it is matched against platform transactions by reference and amount.</DialogDescription></DialogHeader>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="space-y-1"><Label>Gateway</Label><Select value={gateway} onValueChange={setGateway}><SelectTrigger className="w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="esewa">eSewa</SelectItem><SelectItem value="khalti">Khalti</SelectItem><SelectItem value="connectips">connectIPS</SelectItem><SelectItem value="bank">Bank account</SelectItem></SelectContent></Select></div>
          <div className="space-y-1"><Label htmlFor="rs">From</Label><Input id="rs" type="date" value={s} onChange={(x) => setS(x.target.value)} /></div>
          <div className="space-y-1"><Label htmlFor="re">To</Label><Input id="re" type="date" value={e} onChange={(x) => setE(x.target.value)} /></div>
        </div>
        <FileUpload purpose="import" multiple={false} accept=".csv,.xlsx" value={file} onChange={setFile} label="Upload statement (CSV/XLSX)" />
        <DialogFooter><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button disabled={!s || !e || !file.length || create.isPending} onClick={() => create.mutate({ gateway, periodStart: s, periodEnd: e, statementFileId: file[0].id })}>{create.isPending && <Loader2 className="animate-spin" />} Start</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function ResolveRow({ runId, item }: { runId: string; item: ReconciliationItem }) {
  const [open, setOpen] = useState(false)
  const [res, setRes] = useState("")
  const [adj, setAdj] = useState(item.side === "amount_mismatch")
  const resolve = useResolveReconItem(runId)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button size="sm" variant="outline">Resolve</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Resolve {humanize(item.side)}</DialogTitle></DialogHeader>
        <Textarea rows={3} value={res} onChange={(e) => setRes(e.target.value)} placeholder="Root cause and action taken" aria-label="Resolution" />
        <label className="flex items-center gap-2 text-sm"><Checkbox checked={adj} onCheckedChange={(c) => setAdj(!!c)} /> Create an adjustment for the difference (requires approval)</label>
        <DialogFooter><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button disabled={res.trim().length < 10 || resolve.isPending} onClick={() => resolve.mutate({ itemId: item.id, resolution: res.trim(), createAdjustment: adj }, { onSuccess: () => setOpen(false) })}>Resolve</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function RunSheet({ run, onClose }: { run?: ReconciliationRun; onClose: () => void }) {
  const [status, setStatus] = useState("open")
  const items = useReconItems(run?.id, status)
  return (
    <Sheet open={!!run} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-3xl">
        <SheetHeader><SheetTitle>{run?.gateway} · {date(run?.periodStart)} – {date(run?.periodEnd)}</SheetTitle></SheetHeader>
        <div className="space-y-3 px-4 pb-6">
          <Select value={status} onValueChange={setStatus}><SelectTrigger className="w-40"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="open">Open</SelectItem><SelectItem value="resolved">Resolved</SelectItem></SelectContent></Select>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader><TableRow><TableHead>Type</TableHead><TableHead>Gateway ref</TableHead><TableHead>Platform ref</TableHead><TableHead className="text-right">Gateway</TableHead><TableHead className="text-right">Platform</TableHead><TableHead>Date</TableHead><TableHead /></TableRow></TableHeader>
              <TableBody>{items.data?.map((i) => <TableRow key={i.id}><TableCell><StatusBadge tone="warning" label={humanize(i.side)} /></TableCell><TableCell className="font-mono text-xs">{i.gatewayRef ?? "—"}</TableCell><TableCell className="font-mono text-xs">{i.platformRef ?? "—"}</TableCell><TableCell className="text-right tabular-nums">{money(i.gatewayAmount)}</TableCell><TableCell className="text-right tabular-nums">{money(i.platformAmount)}</TableCell><TableCell>{date(i.date)}</TableCell><TableCell>{i.status === "open" && run ? <Can permission={PERMISSIONS.financeManage}><ResolveRow runId={run.id} item={i} /></Can> : <span className="text-xs text-muted-foreground">{i.resolution}</span>}</TableCell></TableRow>)}</TableBody>
            </Table>
          </div>
          {items.data?.length === 0 && <p className="text-sm text-muted-foreground">Nothing here.</p>}
        </div>
      </SheetContent>
    </Sheet>
  )
}

function Runs() {
  const { params, setParams } = useListParams({ sort: "-createdAt" })
  const list = reconRuns.useList(params)
  const [run, setRun] = useState<ReconciliationRun>()
  return (
    <>
      <DataTable query={list} params={params} setParams={setParams} columns={[
        { key: "g", header: "Gateway", cell: (r) => <button type="button" className="font-medium text-primary hover:underline" onClick={() => setRun(r)}>{r.gateway}</button> },
        { key: "p", header: "Period", cell: (r) => `${date(r.periodStart)} – ${date(r.periodEnd)}` },
        { key: "m", header: "Matched", align: "right", cell: (r) => num(r.matched) },
        { key: "u", header: "Unmatched (gw / platform)", align: "right", cell: (r) => <span className={r.unmatchedGateway + r.unmatchedPlatform > 0 ? "text-amber-700" : ""}>{num(r.unmatchedGateway)} / {num(r.unmatchedPlatform)}</span> },
        { key: "d", header: "Difference", align: "right", cell: (r) => <span className={r.amountDifference !== 0 ? "font-medium text-destructive" : ""}>{money(r.amountDifference)}</span> },
        { key: "c", header: "Run", hideOnMobile: true, cell: (r) => `${dateTime(r.createdAt)} · ${r.createdBy.name}` },
        { key: "s", header: "Status", cell: (r) => <StatusBadge status={r.status} /> },
      ]} empty={{ title: "No reconciliation runs" }} />
      <RunSheet run={run} onClose={() => setRun(undefined)} />
    </>
  )
}

export default function ReconciliationPage() { return <><PageHeader title="Reconciliation" description="Match gateway and bank statements with platform records." actions={<Can permission={PERMISSIONS.financeManage}><NewRun /></Can>} /><Suspense><Runs /></Suspense></> }
