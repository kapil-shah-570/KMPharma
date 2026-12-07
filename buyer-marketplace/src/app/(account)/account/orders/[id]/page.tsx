"use client"

import { safeHref } from "@/lib/safe-url"
import { use } from "react"
import Link from "next/link"
import { CheckCircle2, ClipboardCheck, Download, ExternalLink, FileText, MapPin, MessageSquare, RotateCcw, ShieldAlert, Snowflake, Star, Undo2, XCircle } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Progress } from "@/components/ui/progress"
import { Separator } from "@/components/ui/separator"
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { QueryBoundary } from "@/components/common/states"
import { ConfirmDialog } from "@/components/common/confirm-dialog"
import { Can } from "@/components/common/can"
import { Timeline } from "@/components/shared/timeline"
import { VerifiedBadge } from "@/components/marketplace/verified-badge"
import { downloadInvoice, downloadOrderPdf, orders, useOrderActions } from "@/features/orders/api"
import { DisputeDialog, ReturnDialog } from "@/features/orders/request-dialogs"
import { useBulkAddToCart } from "@/features/cart/api"
import { useStartConversation } from "@/features/messages/api"
import { errorMessage } from "@/lib/api/errors"
import { ago, date, dateTime, humanize, money, num } from "@/lib/format"
import { PERMISSIONS } from "@/lib/permissions"

export default function OrderDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const q = orders.useOne(id)
  const { cancel, confirmDelivery } = useOrderActions()
  const bulk = useBulkAddToCart()
  const chat = useStartConversation()
  const dl = (p: Promise<void>) => p.catch((e) => toast.error(errorMessage(e)))

  return (
    <QueryBoundary query={q}>
      {(o) => {
        const totalQty = o.items.reduce((s, i) => s + i.quantity + i.freeQty, 0)
        const shipped = o.items.reduce((s, i) => s + i.fulfilledQty, 0)
        return (
          <>
            <PageHeader
              title={<span className="flex flex-wrap items-center gap-2">Order {o.number} <StatusBadge status={o.status} /> <StatusBadge status={o.paymentStatus} /></span>}
              description={<>{o.supplier.name} <VerifiedBadge verified={o.supplier.verified} label={false} /> · {o.branch.name} · placed {dateTime(o.placedAt)}{o.poNumber && <> · PO <Link className="hover:underline" href={`/account/purchase-orders/${o.purchaseOrderId}`}>{o.poNumber}</Link></>}</>}
              actions={
                <>
                  <Button variant="outline" onClick={() => chat.mutate({ type: "order", participantId: o.supplier.id, referenceId: o.id })} disabled={chat.isPending}><MessageSquare /> Message supplier</Button>
                  <Button variant="outline" onClick={() => dl(downloadOrderPdf(o.id, o.number))}><Download /> PO / order PDF</Button>
                  {o.actions.reorder && <Button variant="outline" disabled={bulk.isPending} onClick={() => bulk.mutate(o.items.map((i) => ({ productId: i.product.id, quantity: i.quantity })))}><RotateCcw /> Repeat order</Button>}
                  <Can permission={PERMISSIONS.ordersManage}>
                    {o.actions.cancel && <ConfirmDialog title="Request cancellation?" description="The supplier must approve cancellations after confirmation. Reserved stock is released and payments refunded on approval." destructive confirmLabel="Request cancellation" reasonLabel="Reason" onConfirm={(reason) => cancel.mutateAsync({ id: o.id, body: { reason: reason! } })} trigger={<Button variant="outline"><XCircle /> Cancel</Button>} />}
                    {o.actions.return && <ReturnDialog order={o} trigger={<Button variant="outline"><Undo2 /> Return / replace</Button>} />}
                    {o.actions.dispute && <DisputeDialog order={o} trigger={<Button variant="outline"><ShieldAlert /> Dispute</Button>} />}
                  </Can>
                  {o.actions.review && <Button asChild><Link href={`/account/reviews/new?orderId=${o.id}`}><Star /> Review supplier</Link></Button>}
                </>
              }
            />
            <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
              <div className="space-y-6 xl:col-span-2">
                <Card>
                  <CardHeader><CardTitle className="text-base">Fulfilment</CardTitle></CardHeader>
                  <CardContent className="space-y-2">
                    <Progress value={totalQty ? (shipped / totalQty) * 100 : 0} aria-label="Shipped" />
                    <p className="text-sm text-muted-foreground">{num(shipped)} of {num(totalQty)} units shipped in {o.shipments.length} shipment(s){o.status === "partially_fulfilled" ? " — remaining items will ship separately" : ""}.</p>
                  </CardContent>
                </Card>

                {o.shipments.map((s) => (
                  <Card key={s.id}>
                    <CardHeader>
                      <CardTitle className="flex flex-wrap items-center gap-2 text-base">Shipment {s.number} <StatusBadge status={s.status} /> {s.coldChain && <span className="inline-flex items-center gap-1 text-xs font-normal text-brand-600"><Snowflake className="size-3.5" /> Cold chain</span>}</CardTitle>
                      <CardAction className="flex flex-wrap gap-2">
                        <Button asChild size="sm" variant={["delivered", "returned"].includes(s.status) ? "outline" : "default"}><Link href={`/account/shipments/${s.id}`}><MapPin /> {["delivered", "returned"].includes(s.status) ? "Journey" : "Track live"}</Link></Button>
                        {s.trackingUrl && /^https:\/\//.test(s.trackingUrl) && <Button asChild size="sm" variant="outline"><a href={safeHref(s.trackingUrl) ?? "#"} target="_blank" rel="noreferrer"><ExternalLink /> Track</a></Button>}
                        {s.status === "delivered" && !s.receiptConfirmed && (
                          <Can permission={PERMISSIONS.grnCreate}>
                            <Button asChild size="sm"><Link href={`/account/purchase-orders/grn/new?orderId=${o.id}&shipmentId=${s.id}`}><ClipboardCheck /> Record goods received</Link></Button>
                            <ConfirmDialog title="Confirm delivery without GRN?" description="Confirms receipt of all items as shipped. Use 'Record goods received' to report short or damaged items." confirmLabel="Confirm delivery" onConfirm={() => confirmDelivery.mutateAsync({ id: o.id, body: { shipmentId: s.id } })} trigger={<Button size="sm" variant="outline"><CheckCircle2 /> Confirm</Button>} />
                          </Can>
                        )}
                        {s.receiptConfirmed && <StatusBadge tone="success" label="Receipt confirmed" />}
                      </CardAction>
                    </CardHeader>
                    <CardContent className="grid grid-cols-1 gap-6 md:grid-cols-2">
                      <div className="text-sm">
                        <p className="mb-2 text-muted-foreground">{s.carrier ?? "Supplier fleet"}{s.trackingNumber ? ` · ${s.trackingNumber}` : ""}</p>
                        {s.status !== "delivered" && (s.currentLocation || s.eta) && (
                          <p className="mb-2 flex flex-wrap items-center gap-1.5"><MapPin className="size-4 text-primary" />{s.currentLocation?.label ?? "On the move"}{s.currentLocation && <span className="text-xs text-muted-foreground">· {ago(s.currentLocation.at)}</span>}{s.eta && <span className="text-xs text-muted-foreground">· ETA {dateTime(s.eta)}</span>}</p>
                        )}
                        <ul className="space-y-1">{s.items.map((i, idx) => <li key={idx}>{i.productName} × <b>{num(i.quantity)}</b> <span className="text-xs text-muted-foreground">batch {i.batchNumber}{i.expiresAt ? `, exp ${date(i.expiresAt, "MMM yyyy")}` : ""}</span></li>)}</ul>
                      </div>
                      <Timeline entries={[...s.events].reverse().map((e, i) => ({ id: String(i), title: e.status, note: e.note, meta: e.location, createdAt: e.createdAt, tone: e.status === "delivered" ? "success" : e.status === "failed" ? "danger" : "default" }))} />
                    </CardContent>
                  </Card>
                ))}

                <Card>
                  <CardHeader><CardTitle className="text-base">Items & pricing</CardTitle></CardHeader>
                  <CardContent className="overflow-x-auto">
                    <Table>
                      <TableHeader><TableRow><TableHead>Product</TableHead><TableHead className="text-right">Ordered</TableHead><TableHead className="text-right">Shipped</TableHead><TableHead className="text-right">Received</TableHead><TableHead className="text-right">Unit</TableHead><TableHead className="text-right">Total</TableHead></TableRow></TableHeader>
                      <TableBody>
                        {o.items.map((i) => (
                          <TableRow key={i.id}>
                            <TableCell><Link href={`/products/${i.product.slug}`} className="font-medium hover:underline">{i.product.name}</Link>{i.discount > 0 && <p className="text-xs text-emerald-700">Discount −{money(i.discount, o.currency)}</p>}</TableCell>
                            <TableCell className="text-right tabular-nums">{num(i.quantity)}{i.freeQty ? <span className="block text-xs text-emerald-700">+{num(i.freeQty)} free</span> : null}</TableCell>
                            <TableCell className="text-right tabular-nums">{num(i.fulfilledQty)}</TableCell>
                            <TableCell className="text-right tabular-nums">{num(i.receivedQty)}</TableCell>
                            <TableCell className="text-right tabular-nums">{money(i.unitPrice, o.currency)}</TableCell>
                            <TableCell className="text-right font-medium tabular-nums">{money(i.total, o.currency)}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                      <TableFooter className="bg-transparent">
                        {[["Subtotal", o.subtotal], ["Discount", -o.discount], ["Tax", o.tax], ["Shipping", o.shipping]].map(([l, v]) => <TableRow key={l as string} className="border-0 hover:bg-transparent"><TableCell colSpan={5} className="py-1 text-right text-muted-foreground">{l}</TableCell><TableCell className="py-1 text-right tabular-nums">{money(v as number, o.currency)}</TableCell></TableRow>)}
                        <TableRow className="hover:bg-transparent"><TableCell colSpan={5} className="text-right font-semibold">Total</TableCell><TableCell className="text-right text-base font-semibold tabular-nums">{money(o.total, o.currency)}</TableCell></TableRow>
                      </TableFooter>
                    </Table>
                  </CardContent>
                </Card>
              </div>
              <div className="space-y-6">
                <Card>
                  <CardHeader><CardTitle className="text-base">Invoice & payment</CardTitle></CardHeader>
                  <CardContent className="space-y-3 text-sm">
                    <div className="flex justify-between"><span className="text-muted-foreground">Method</span><span>{humanize(o.paymentMethod)}</span></div>
                    <div className="flex justify-between"><span className="text-muted-foreground">Status</span><StatusBadge status={o.paymentStatus} /></div>
                    {o.invoice ? <Button variant="outline" className="w-full" onClick={() => dl(downloadInvoice(o.invoice!.id, o.invoice!.number))}><FileText /> Download invoice {o.invoice.number}</Button> : <p className="text-muted-foreground">Invoice is issued by the supplier after dispatch.</p>}
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader><CardTitle className="text-base">Delivery address</CardTitle></CardHeader>
                  <CardContent className="text-sm text-muted-foreground">{[o.shippingAddress.line1, o.shippingAddress.line2, o.shippingAddress.city, o.shippingAddress.district, o.shippingAddress.province].filter(Boolean).join(", ")}</CardContent>
                </Card>
                <Card>
                  <CardHeader><CardTitle className="text-base">Order history</CardTitle></CardHeader>
                  <CardContent><Timeline entries={[...o.timeline].reverse().map((e) => ({ id: e.id, title: e.status, note: e.note, createdAt: e.createdAt, meta: e.actor ? `${e.actor.name}` : undefined, tone: ["cancelled", "rejected", "disputed"].includes(e.status) ? "danger" : ["delivered", "completed"].includes(e.status) ? "success" : "default" }))} /></CardContent>
                </Card>
                <Separator />
              </div>
            </div>
          </>
        )
      }}
    </QueryBoundary>
  )
}
