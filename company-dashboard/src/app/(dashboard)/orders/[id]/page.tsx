"use client"

import { use } from "react"
import Link from "next/link"
import { Check, FileText, MessageSquare, PackageCheck, Play, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Separator } from "@/components/ui/separator"
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { QueryBoundary } from "@/components/common/states"
import { ConfirmDialog } from "@/components/common/confirm-dialog"
import { Can } from "@/components/common/can"
import { Timeline } from "@/components/shared/timeline"
import { downloadInvoicePdf, orders, useOrderActions } from "@/features/orders/api"
import { AllocationDialog } from "@/features/orders/allocation-dialog"
import { CreateShipmentDialog } from "@/features/orders/create-shipment-dialog"
import { useStartConversation } from "@/features/messages/api"
import { date, humanize, money, num } from "@/lib/format"
import { PERMISSIONS } from "@/lib/permissions"
import type { Order } from "@/types/domain"
import { toast } from "sonner"
import { errorMessage } from "@/lib/api/errors"

function Actions({ o }: { o: Order }) {
  const a = useOrderActions()
  const fullyAllocated = o.items.every((i) => i.allocations.reduce((s, x) => s + x.quantity, 0) >= i.quantity + i.freeQty)
  const canShip = ["confirmed", "processing", "packed", "partially_fulfilled"].includes(o.status) && fullyAllocated
  return (
    <Can permission={PERMISSIONS.ordersWrite}>
      {o.status === "pending" && (
        <>
          <ConfirmDialog
            title="Reject order?"
            description="The buyer is notified with your reason. This cannot be undone."
            destructive confirmLabel="Reject order" reasonLabel="Reason for rejection"
            onConfirm={(reason) => a.reject.mutateAsync({ id: o.id, body: { reason: reason! } })}
            trigger={<Button variant="outline"><X /> Reject</Button>}
          />
          <ConfirmDialog
            title="Confirm order?"
            description="Stock will be reserved using FEFO allocation from sellable batches."
            confirmLabel="Confirm order"
            onConfirm={() => a.confirm.mutateAsync({ id: o.id })}
            trigger={<Button><Check /> Confirm</Button>}
          />
        </>
      )}
      {o.status === "cancellation_requested" && (
        <>
          <ConfirmDialog title="Decline cancellation?" confirmLabel="Decline" reasonLabel="Reason" onConfirm={(reason) => a.cancellation.mutateAsync({ id: o.id, body: { decision: "decline", reason } })} trigger={<Button variant="outline">Decline cancellation</Button>} />
          <ConfirmDialog title="Approve cancellation?" description="Reserved stock is released and any payment is refunded." destructive confirmLabel="Approve" onConfirm={() => a.cancellation.mutateAsync({ id: o.id, body: { decision: "approve" } })} trigger={<Button variant="destructive">Approve cancellation</Button>} />
        </>
      )}
      {o.status === "confirmed" && <Button variant="outline" onClick={() => a.setStatus.mutate({ id: o.id, body: { status: "processing" } })}><Play /> Start processing</Button>}
      {o.status === "processing" && <Button variant="outline" onClick={() => a.setStatus.mutate({ id: o.id, body: { status: "packed" } })}><PackageCheck /> Mark packed</Button>}
      {canShip && <CreateShipmentDialog order={o} />}
    </Can>
  )
}

export default function OrderDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const q = orders.useOne(id)
  const { invoice } = useOrderActions()
  const chat = useStartConversation()

  return (
    <QueryBoundary query={q}>
      {(o) => {
        const allocatable = ["confirmed", "processing", "packed", "partially_fulfilled"].includes(o.status)
        return (
          <>
            <PageHeader
              title={<span className="flex flex-wrap items-center gap-2">Order {o.number} <StatusBadge status={o.status} /> <StatusBadge status={o.paymentStatus} /></span>}
              description={`Placed ${date(o.placedAt, "dd MMM yyyy, HH:mm")}${o.rfqId ? " · from RFQ" : ""}${o.contractId ? " · under contract" : ""}`}
              actions={
                <>
                  <Button variant="outline" disabled={chat.isPending} onClick={() => chat.mutate({ type: "order", referenceId: o.id, participantId: o.buyer.id })}><MessageSquare /> Message buyer</Button>
                  <Actions o={o} />
                </>
              }
            />
            {o.rejectionReason && <p role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800"><b>Rejected:</b> {o.rejectionReason}</p>}
            {o.cancellationReason && <p role="status" className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"><b>Cancellation reason:</b> {o.cancellationReason}</p>}
            <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
              <div className="space-y-6 xl:col-span-2">
                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">Items & pricing</CardTitle>
                    {allocatable && <CardAction><Can permission={PERMISSIONS.ordersWrite}><AllocationDialog order={o} /></Can></CardAction>}
                  </CardHeader>
                  <CardContent className="overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Product</TableHead>
                          <TableHead className="text-right">Qty</TableHead>
                          <TableHead className="text-right">Unit price</TableHead>
                          <TableHead className="text-right">Discount</TableHead>
                          <TableHead className="text-right">Tax</TableHead>
                          <TableHead className="text-right">Total</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {o.items.map((i) => (
                          <TableRow key={i.id} className="align-top">
                            <TableCell>
                              <Link href={`/products/${i.product.id}`} className="font-medium hover:underline">{i.product.name}</Link>
                              <p className="font-mono text-xs text-muted-foreground">{i.product.sku}</p>
                              {i.allocations.length > 0 ? (
                                <ul className="mt-1 space-y-0.5 text-xs text-muted-foreground">
                                  {i.allocations.map((a) => <li key={a.batchId}>Batch <span className="font-mono">{a.batchNumber}</span> · exp {date(a.expiresAt)} · {a.warehouseName} × {num(a.quantity)}</li>)}
                                </ul>
                              ) : allocatable ? <p className="mt-1 text-xs text-amber-700">Not allocated</p> : null}
                            </TableCell>
                            <TableCell className="text-right tabular-nums">
                              {num(i.quantity)}{i.freeQty > 0 && <p className="text-xs text-emerald-700">+{num(i.freeQty)} free</p>}
                              {i.fulfilledQty > 0 && <p className="text-xs text-muted-foreground">{num(i.fulfilledQty)} shipped</p>}
                            </TableCell>
                            <TableCell className="text-right tabular-nums">{money(i.unitPrice, o.currency)}</TableCell>
                            <TableCell className="text-right tabular-nums text-emerald-700">{i.discount ? `−${money(i.discount, o.currency)}` : "—"}</TableCell>
                            <TableCell className="text-right tabular-nums">{money(i.tax, o.currency)}<p className="text-xs text-muted-foreground">{i.taxRate}%</p></TableCell>
                            <TableCell className="text-right font-medium tabular-nums">{money(i.total, o.currency)}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                      <TableFooter className="bg-transparent">
                        {[
                          ["Subtotal", money(o.subtotal, o.currency)],
                          ["Discount", `−${money(o.discount, o.currency)}`],
                          ["Tax", money(o.tax, o.currency)],
                          ["Shipping", money(o.shipping, o.currency)],
                        ].map(([l, v]) => (
                          <TableRow key={l} className="border-0 hover:bg-transparent"><TableCell colSpan={5} className="py-1 text-right text-muted-foreground">{l}</TableCell><TableCell className="py-1 text-right tabular-nums">{v}</TableCell></TableRow>
                        ))}
                        <TableRow className="hover:bg-transparent"><TableCell colSpan={5} className="text-right font-semibold">Total</TableCell><TableCell className="text-right text-base font-semibold tabular-nums">{money(o.total, o.currency)}</TableCell></TableRow>
                      </TableFooter>
                    </Table>
                    <p className="mt-2 text-xs text-muted-foreground">Prices are locked at the time of order and are unaffected by later price changes.</p>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader><CardTitle className="text-base">Shipments</CardTitle></CardHeader>
                  <CardContent>
                    {o.shipments.length === 0 ? <p className="text-sm text-muted-foreground">No shipments yet.</p> : (
                      <ul className="divide-y">
                        {o.shipments.map((s) => (
                          <li key={s.id} className="flex items-center justify-between py-2">
                            <Link href={`/logistics/${s.id}`} className="font-medium hover:underline">{s.number}</Link>
                            <StatusBadge status={s.status} />
                          </li>
                        ))}
                      </ul>
                    )}
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader><CardTitle className="text-base">Order timeline</CardTitle></CardHeader>
                  <CardContent>
                    <Timeline
                      entries={[...o.timeline].reverse().map((e) => ({
                        id: e.id, title: e.status, note: e.note, createdAt: e.createdAt,
                        meta: e.actor ? `${e.actor.name} (${e.actor.side})` : undefined,
                        tone: ["rejected", "cancelled", "disputed"].includes(e.status) ? "danger" : ["delivered", "completed"].includes(e.status) ? "success" : "default",
                      }))}
                    />
                  </CardContent>
                </Card>
              </div>

              <div className="space-y-6">
                <Card>
                  <CardHeader><CardTitle className="text-base">Buyer</CardTitle></CardHeader>
                  <CardContent className="space-y-1 text-sm">
                    <Link href={`/customers/${o.buyer.id}`} className="font-medium hover:underline">{o.buyer.name}</Link>
                    <p className="capitalize text-muted-foreground">{o.buyer.type}</p>
                    {o.buyer.licenseNumber && <p>License: {o.buyer.licenseNumber}</p>}
                    {o.buyer.email && <p>{o.buyer.email}</p>}
                    {o.buyer.phone && <p>{o.buyer.phone}</p>}
                    <Separator className="my-3" />
                    <p className="font-medium">Ship to</p>
                    <p className="text-muted-foreground">{[o.shippingAddress.line1, o.shippingAddress.line2, o.shippingAddress.city, o.shippingAddress.district, o.shippingAddress.province].filter(Boolean).join(", ")}</p>
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader><CardTitle className="text-base">Invoice & payment</CardTitle></CardHeader>
                  <CardContent className="space-y-3 text-sm">
                    <div className="flex justify-between"><span className="text-muted-foreground">Payment method</span><span>{humanize(o.paymentMethod)}</span></div>
                    <div className="flex justify-between"><span className="text-muted-foreground">Payment status</span><StatusBadge status={o.paymentStatus} /></div>
                    {o.invoice ? (
                      <Button variant="outline" className="w-full" onClick={() => downloadInvoicePdf(o.invoice!.id, o.invoice!.number).catch((e) => toast.error(errorMessage(e)))}><FileText /> Download {o.invoice.number}</Button>
                    ) : (
                      !["pending", "rejected", "cancelled"].includes(o.status) && (
                        <Can permission={PERMISSIONS.financeWrite}>
                          <Button variant="outline" className="w-full" disabled={invoice.isPending} onClick={() => invoice.mutate({ id: o.id })}><FileText /> Generate invoice</Button>
                        </Can>
                      )
                    )}
                  </CardContent>
                </Card>
                {o.notes && (
                  <Card>
                    <CardHeader><CardTitle className="text-base">Buyer notes</CardTitle></CardHeader>
                    <CardContent><p className="whitespace-pre-line text-sm">{o.notes}</p></CardContent>
                  </Card>
                )}
              </div>
            </div>
          </>
        )
      }}
    </QueryBoundary>
  )
}
