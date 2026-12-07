"use client"

import { use } from "react"
import Link from "next/link"
import { AlertTriangle, Check, Download, Pencil, Send, X, XCircle } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { QueryBoundary } from "@/components/common/states"
import { ConfirmDialog } from "@/components/common/confirm-dialog"
import { Can } from "@/components/common/can"
import { downloadPoPdf, purchaseOrders, usePOActions } from "@/features/purchase-orders/api"
import { errorMessage } from "@/lib/api/errors"
import { date, dateTime, humanize, money, num } from "@/lib/format"
import { PERMISSIONS } from "@/lib/permissions"
import { cn } from "@/lib/utils"

export default function PODetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const q = purchaseOrders.useOne(id)
  const a = usePOActions()
  return (
    <QueryBoundary query={q}>
      {(po) => {
        const editable = ["draft", "rejected", "approved", "sent", "accepted"].includes(po.status)
        return (
          <>
            <PageHeader
              title={<span className="flex flex-wrap items-center gap-2">{po.number} <span className="text-base font-normal text-muted-foreground">v{po.version}</span> <StatusBadge status={po.status} /></span>}
              description={`${po.branch.name} · ${humanize(po.source)} · requested by ${po.requestedBy.name} on ${date(po.createdAt)}${po.requiredBy ? ` · required by ${date(po.requiredBy)}` : ""}`}
              actions={
                <>
                  <Button variant="outline" onClick={() => downloadPoPdf(po.id, po.number).catch((e) => toast.error(errorMessage(e)))}><Download /> PDF</Button>
                  <Can permission={PERMISSIONS.poCreate}>
                    {editable && <Button asChild variant="outline"><Link href={`/account/purchase-orders/${po.id}/edit`}><Pencil /> {po.status === "draft" ? "Edit" : "Amend"}</Link></Button>}
                    {po.status === "draft" && <Button onClick={() => a.submit.mutate({ id: po.id })} disabled={a.submit.isPending}><Send /> Submit for approval</Button>}
                    {po.status === "approved" && <ConfirmDialog title="Send to suppliers?" description="Prices and stock are re-confirmed, then one order is created per supplier." confirmLabel="Send" onConfirm={() => a.place.mutateAsync({ id: po.id })} trigger={<Button><Send /> Send to suppliers</Button>} />}
                    {["draft", "pending_approval", "approved"].includes(po.status) && <ConfirmDialog title="Cancel purchase order?" destructive confirmLabel="Cancel PO" reasonLabel="Reason" onConfirm={(r) => a.cancel.mutateAsync({ id: po.id, body: { reason: r! } })} trigger={<Button variant="ghost"><XCircle /> Cancel</Button>} />}
                    {po.status === "received" && <Button variant="outline" onClick={() => a.close.mutate({ id: po.id })}>Close PO</Button>}
                  </Can>
                  {po.pendingWithMe && (
                    <Can permission={PERMISSIONS.poApprove}>
                      <ConfirmDialog title="Reject purchase order?" destructive confirmLabel="Reject" reasonLabel="Comment for requester" onConfirm={(c) => a.reject.mutateAsync({ id: po.id, body: { comment: c! } })} trigger={<Button variant="outline"><X /> Reject</Button>} />
                      <ConfirmDialog title={`Approve ${money(po.total, po.currency)}?`} confirmLabel="Approve" reasonLabel="Comment (optional)" reasonRequired={false} onConfirm={(c) => a.approve.mutateAsync({ id: po.id, body: { comment: c } })} trigger={<Button><Check /> Approve</Button>} />
                    </Can>
                  )}
                </>
              }
            />
            <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
              <div className="space-y-6 xl:col-span-2">
                <Card>
                  <CardHeader><CardTitle className="text-base">Items</CardTitle></CardHeader>
                  <CardContent className="overflow-x-auto">
                    <Table>
                      <TableHeader><TableRow><TableHead>Product</TableHead><TableHead>Supplier</TableHead><TableHead className="text-right">Qty</TableHead><TableHead className="text-right">Received</TableHead><TableHead className="text-right">Unit</TableHead><TableHead className="text-right">Total</TableHead></TableRow></TableHeader>
                      <TableBody>{po.items.map((i, idx) => (
                        <TableRow key={i.id ?? idx}><TableCell className="font-medium">{i.productName}</TableCell><TableCell>{i.supplierName}</TableCell><TableCell className="text-right tabular-nums">{num(i.quantity)}</TableCell><TableCell className="text-right tabular-nums">{num(i.receivedQty ?? 0)}</TableCell><TableCell className="text-right tabular-nums">{money(i.unitPrice, po.currency)}</TableCell><TableCell className="text-right tabular-nums">{money(i.total, po.currency)}</TableCell></TableRow>
                      ))}</TableBody>
                      <TableFooter className="bg-transparent">
                        <TableRow className="border-0 hover:bg-transparent"><TableCell colSpan={5} className="text-right text-muted-foreground">Subtotal</TableCell><TableCell className="text-right tabular-nums">{money(po.subtotal, po.currency)}</TableCell></TableRow>
                        <TableRow className="border-0 hover:bg-transparent"><TableCell colSpan={5} className="text-right text-muted-foreground">Tax</TableCell><TableCell className="text-right tabular-nums">{money(po.tax, po.currency)}</TableCell></TableRow>
                        <TableRow className="hover:bg-transparent"><TableCell colSpan={5} className="text-right font-semibold">Total</TableCell><TableCell className="text-right font-semibold tabular-nums">{money(po.total, po.currency)}</TableCell></TableRow>
                      </TableFooter>
                    </Table>
                    {po.notes && <p className="mt-3 whitespace-pre-line text-sm text-muted-foreground">{po.notes}</p>}
                  </CardContent>
                </Card>
                {po.invoiceMatch && (
                  <Card className={cn(po.invoiceMatch.status === "mismatch" && "border-amber-300")}>
                    <CardHeader><CardTitle className="flex items-center gap-2 text-base">Invoice matching (PO ↔ GRN ↔ invoice) <StatusBadge status={po.invoiceMatch.status === "matched" ? "completed" : po.invoiceMatch.status === "mismatch" ? "disputed" : "pending"} label={humanize(po.invoiceMatch.status)} /></CardTitle></CardHeader>
                    <CardContent>
                      {po.invoiceMatch.discrepancies.length === 0 ? <p className="text-sm text-muted-foreground">{po.invoiceMatch.status === "matched" ? "Invoiced quantities and prices match the PO and goods received." : "Waiting for invoices and goods receipts."}</p> : (
                        <Table>
                          <TableHeader><TableRow><TableHead>Product</TableHead><TableHead>Field</TableHead><TableHead className="text-right">Expected</TableHead><TableHead className="text-right">Invoiced</TableHead></TableRow></TableHeader>
                          <TableBody>{po.invoiceMatch.discrepancies.map((d, i) => <TableRow key={i}><TableCell><AlertTriangle className="mr-1 inline size-3.5 text-amber-600" />{d.productName}</TableCell><TableCell>{humanize(d.field)}</TableCell><TableCell className="text-right tabular-nums">{d.field === "quantity" ? num(d.expected) : money(d.expected)}</TableCell><TableCell className="text-right tabular-nums">{d.field === "quantity" ? num(d.actual) : money(d.actual)}</TableCell></TableRow>)}</TableBody>
                        </Table>
                      )}
                    </CardContent>
                  </Card>
                )}
                <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
                  <Card>
                    <CardHeader><CardTitle className="text-base">Supplier orders</CardTitle></CardHeader>
                    <CardContent>{po.orders.length === 0 ? <p className="text-sm text-muted-foreground">Created when the PO is sent.</p> : <ul className="divide-y text-sm">{po.orders.map((o) => <li key={o.id} className="flex items-center justify-between py-2"><Link href={`/account/orders/${o.id}`} className="hover:underline">{o.number} <span className="text-muted-foreground">· {o.supplierName}</span></Link><StatusBadge status={o.status} /></li>)}</ul>}</CardContent>
                  </Card>
                  <Card>
                    <CardHeader><CardTitle className="text-base">Goods received notes</CardTitle></CardHeader>
                    <CardContent>{po.goodsReceipts.length === 0 ? <p className="text-sm text-muted-foreground">None yet.</p> : <ul className="divide-y text-sm">{po.goodsReceipts.map((g) => <li key={g.id} className="flex justify-between py-2"><span>{g.number}</span><span className="text-muted-foreground">{date(g.receivedAt)}</span></li>)}</ul>}</CardContent>
                  </Card>
                </div>
              </div>
              <div className="space-y-6">
                <Card>
                  <CardHeader><CardTitle className="text-base">Approval chain</CardTitle></CardHeader>
                  <CardContent>
                    {po.approvals.length === 0 ? <p className="text-sm text-muted-foreground">{po.status === "draft" ? "Determined by your approval rules on submission." : "No approval required."}</p> : (
                      <ol className="space-y-3">{po.approvals.map((ap, i) => (
                        <li key={i} className="flex gap-3 text-sm">
                          <span className={cn("mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold", ap.decision === "approved" ? "bg-emerald-100 text-emerald-700" : ap.decision === "rejected" ? "bg-red-100 text-red-700" : "bg-muted text-muted-foreground")}>{ap.decision === "approved" ? <Check className="size-3.5" /> : ap.decision === "rejected" ? <X className="size-3.5" /> : ap.level}</span>
                          <div><p className="font-medium">Level {ap.level} · {ap.approver.name}</p><p className="text-xs text-muted-foreground">{ap.decision ? `${humanize(ap.decision)} ${dateTime(ap.decidedAt)}` : "Pending"}</p>{ap.comment && <p className="mt-1 text-xs italic">“{ap.comment}”</p>}</div>
                        </li>
                      ))}</ol>
                    )}
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader><CardTitle className="text-base">Amendments</CardTitle></CardHeader>
                  <CardContent>{po.amendments.length === 0 ? <p className="text-sm text-muted-foreground">Original version.</p> : <ul className="space-y-2 text-sm">{po.amendments.map((am) => <li key={am.version}><p className="font-medium">v{am.version} · {am.by}</p><p className="text-muted-foreground">{am.summary}</p><p className="text-xs text-muted-foreground">{dateTime(am.createdAt)}</p></li>)}</ul>}</CardContent>
                </Card>
              </div>
            </div>
          </>
        )
      }}
    </QueryBoundary>
  )
}
