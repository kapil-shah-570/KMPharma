"use client"

import { use, useState } from "react"
import Link from "next/link"
import { Loader2, Pause, Play, Snowflake } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Textarea } from "@/components/ui/textarea"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { ConfirmDialog } from "@/components/common/confirm-dialog"
import { Can } from "@/components/common/can"
import { QueryBoundary } from "@/components/common/states"
import { Timeline } from "@/components/shared/timeline"
import { AuditTrail } from "@/components/admin/audit-trail"
import { orders, useOrderInterventions } from "@/features/admin/orders"
import { dateTime, humanize, money, num } from "@/lib/format"
import { BUYER_TYPE_LABELS, PERMISSIONS } from "@/lib/permissions"
import type { SubOrder } from "@/types/domain"

function CancelSubOrder({ orderId, s }: { orderId: string; s: SubOrder }) {
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState("")
  const [refund, setRefund] = useState(true)
  const { cancelSubOrder } = useOrderInterventions()
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button size="sm" variant="ghost" className="text-destructive">Cancel sub-order</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Cancel {s.number}?</DialogTitle><DialogDescription>Administrative cancellation releases reserved stock. Both parties are notified. This requires MFA confirmation and is permanently logged.</DialogDescription></DialogHeader>
        <Label htmlFor="cr">Reason</Label><Textarea id="cr" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
        <label className="flex items-center gap-2 text-sm"><Checkbox checked={refund} onCheckedChange={(c) => setRefund(!!c)} /> Issue full refund of amounts paid for this sub-order</label>
        <DialogFooter><Button variant="outline" onClick={() => setOpen(false)}>Back</Button><Button variant="destructive" disabled={reason.trim().length < 10 || cancelSubOrder.isPending} onClick={() => cancelSubOrder.mutate({ id: orderId, body: { subOrderId: s.id, reason: reason.trim(), refund } }, { onSuccess: () => setOpen(false) })}>{cancelSubOrder.isPending && <Loader2 className="animate-spin" />} Cancel sub-order</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export default function AdminOrderDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const q = orders.useOne(id)
  const iv = useOrderInterventions()
  return (
    <QueryBoundary query={q}>
      {(o) => (
        <>
          <PageHeader
            title={<span className="flex flex-wrap items-center gap-2">{o.number} <StatusBadge status={o.status} /> <StatusBadge status={o.paymentStatus} />{o.onHold && <StatusBadge tone="warning" label="On hold" />}</span>}
            description={<>Buyer <Link href={`/buyers/${o.buyer.id}`} className="hover:underline">{o.buyer.name}</Link> ({BUYER_TYPE_LABELS[o.buyer.type]}) · {dateTime(o.placedAt)} · {money(o.total, o.currency)}</>}
            actions={
              <Can permission={PERMISSIONS.ordersIntervene}>
                {!o.onHold ? <ConfirmDialog title="Place order on hold?" description="Stops fulfilment and payouts for all sub-orders until released." destructive confirmLabel="Hold order" reasonLabel="Reason" onConfirm={(r) => iv.hold.mutateAsync({ id: o.id, body: { reason: r! } })} trigger={<Button variant="outline"><Pause /> Hold</Button>} />
                  : <ConfirmDialog title="Release hold?" confirmLabel="Release" reasonLabel="Reason" onConfirm={(r) => iv.release.mutateAsync({ id: o.id, body: { reason: r! } })} trigger={<Button><Play /> Release hold</Button>} />}
                <ConfirmDialog title="Add internal note" confirmLabel="Add note" reasonLabel="Note (admins only)" onConfirm={(n) => iv.addNote.mutateAsync({ id: o.id, body: { note: n! } })} trigger={<Button variant="ghost">Add note</Button>} />
              </Can>
            }
          />
          {o.holdReason && <p className="mb-4 rounded-lg border bg-amber-50 p-3 text-sm text-amber-900"><b>Hold reason:</b> {o.holdReason}</p>}
          <div className="space-y-6">
            {o.subOrders.map((s) => (
              <Card key={s.id}>
                <CardHeader>
                  <CardTitle className="flex flex-wrap items-center gap-2 text-base">{s.number} · <Link href={`/companies/${s.seller.id}`} className="hover:underline">{s.seller.name}</Link> <StatusBadge status={s.status} /> <StatusBadge status={s.paymentStatus} /></CardTitle>
                  <CardAction><Can permission={PERMISSIONS.ordersIntervene}>{!["cancelled", "completed", "delivered"].includes(s.status) && <CancelSubOrder orderId={o.id} s={s} />}</Can></CardAction>
                </CardHeader>
                <CardContent className="grid grid-cols-1 gap-6 xl:grid-cols-3">
                  <div className="space-y-4 xl:col-span-2">
                    {s.cancellationRequest && s.cancellationRequest.status === "requested" && (
                      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm">
                        <span className="flex-1"><b>Cancellation requested</b> {dateTime(s.cancellationRequest.requestedAt)}: {s.cancellationRequest.reason}</span>
                        <Can permission={PERMISSIONS.ordersIntervene}>
                          <ConfirmDialog title="Decline cancellation?" confirmLabel="Decline" reasonLabel="Reason" onConfirm={(r) => iv.decideCancellation.mutateAsync({ id: o.id, body: { subOrderId: s.id, decision: "decline", reason: r! } })} trigger={<Button size="sm" variant="outline">Decline</Button>} />
                          <ConfirmDialog title="Approve cancellation?" destructive confirmLabel="Approve" reasonLabel="Reason" onConfirm={(r) => iv.decideCancellation.mutateAsync({ id: o.id, body: { subOrderId: s.id, decision: "approve", reason: r! } })} trigger={<Button size="sm">Approve</Button>} />
                        </Can>
                      </div>
                    )}
                    <div className="overflow-x-auto">
                      <Table>
                        <TableHeader><TableRow><TableHead>Item</TableHead><TableHead>Class</TableHead><TableHead className="text-right">Qty</TableHead><TableHead className="text-right">Fulfilled</TableHead><TableHead className="text-right">Unit</TableHead><TableHead className="text-right">Total</TableHead></TableRow></TableHeader>
                        <TableBody>{s.items.map((i) => <TableRow key={i.id}><TableCell><Link href={`/products/${i.productId}`} className="hover:underline">{i.productName}</Link></TableCell><TableCell><StatusBadge tone={i.prescriptionClass === "narcotic" || i.prescriptionClass === "controlled" ? "danger" : "neutral"} label={humanize(i.prescriptionClass)} /></TableCell><TableCell className="text-right tabular-nums">{num(i.quantity)}</TableCell><TableCell className="text-right tabular-nums">{num(i.fulfilledQty)}</TableCell><TableCell className="text-right tabular-nums">{money(i.unitPrice)}</TableCell><TableCell className="text-right tabular-nums">{money(i.total)}</TableCell></TableRow>)}</TableBody>
                      </Table>
                    </div>
                    <dl className="flex flex-wrap justify-end gap-x-6 gap-y-1 text-sm tabular-nums">
                      <div><dt className="inline text-muted-foreground">Subtotal </dt><dd className="inline">{money(s.subtotal)}</dd></div>
                      <div><dt className="inline text-muted-foreground">Tax </dt><dd className="inline">{money(s.tax)}</dd></div>
                      <div><dt className="inline text-muted-foreground">Shipping </dt><dd className="inline">{money(s.shipping)}</dd></div>
                      <div><dt className="inline text-muted-foreground">Commission </dt><dd className="inline">{money(s.commission)}</dd></div>
                      <div className="font-semibold"><dt className="inline">Total </dt><dd className="inline">{money(s.total)}</dd></div>
                    </dl>
                    <div>
                      <p className="mb-2 text-sm font-medium">Shipments</p>
                      {s.shipments.length === 0 ? <p className="text-sm text-muted-foreground">None yet · delivery {humanize(s.deliveryStatus)}</p> : <ul className="divide-y rounded-md border text-sm">{s.shipments.map((sh) => <li key={sh.id} className="flex items-center justify-between px-3 py-2"><Link href={`/logistics?search=${sh.number}`} className="inline-flex items-center gap-1 hover:underline">{sh.number}{sh.coldChain && <Snowflake className="size-3.5 text-brand-600" />}</Link><span className="text-xs text-muted-foreground">{sh.trackingNumber}</span><StatusBadge status={sh.status} /></li>)}</ul>}
                    </div>
                  </div>
                  <div><p className="mb-3 text-sm font-medium">Timeline</p><Timeline entries={[...s.timeline].reverse().map((e) => ({ id: e.id, title: e.status, note: e.note, createdAt: e.createdAt, meta: e.actor ? `${e.actor.name} (${e.actor.side})` : undefined }))} /></div>
                </CardContent>
              </Card>
            ))}
            <Card><CardHeader><CardTitle className="text-base">Administrative actions</CardTitle></CardHeader><CardContent><AuditTrail type="order" id={o.id} /></CardContent></Card>
          </div>
        </>
      )}
    </QueryBoundary>
  )
}
