"use client"

import { safeHref } from "@/lib/safe-url"
import { use, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Check, Loader2, MessageSquare, Paperclip, Repeat, Send, Trophy, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { Textarea } from "@/components/ui/textarea"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { EmptyState, QueryBoundary } from "@/components/common/states"
import { ConfirmDialog } from "@/components/common/confirm-dialog"
import { Can } from "@/components/common/can"
import { VerifiedBadge } from "@/components/marketplace/verified-badge"
import { rfqs, useNegotiation, useQuotations, useRfqActions } from "@/features/rfqs/api"
import { date, dateTime, money, num } from "@/lib/format"
import { PERMISSIONS } from "@/lib/permissions"
import { cn } from "@/lib/utils"
import type { Quotation, RFQ } from "@/types/domain"

function CounterDialog({ rfq, quote }: { rfq: RFQ; quote: Quotation }) {
  const [open, setOpen] = useState(false)
  const [prices, setPrices] = useState<Record<string, number>>(() => Object.fromEntries(quote.items.map((i) => [i.rfqItemId, i.unitPrice])))
  const [message, setMessage] = useState("")
  const a = useRfqActions(rfq.id)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button size="sm" variant="outline"><Repeat /> Counter</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Counteroffer to {quote.supplier.name}</DialogTitle><DialogDescription>Propose target unit prices. The supplier can revise their quotation.</DialogDescription></DialogHeader>
        <div className="space-y-2">
          {quote.items.map((i) => (
            <div key={i.rfqItemId} className="grid grid-cols-[1fr_130px] items-center gap-2 text-sm">
              <span>{i.productName} <span className="text-xs text-muted-foreground">(quoted {money(i.unitPrice)})</span></span>
              <Input type="number" min={0} step="0.01" aria-label={`Target price for ${i.productName}`} value={prices[i.rfqItemId]} onChange={(e) => setPrices((p) => ({ ...p, [i.rfqItemId]: Number(e.target.value) }))} />
            </div>
          ))}
          <Label htmlFor="cm">Message</Label>
          <Textarea id="cm" rows={3} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Explain your target, volumes, payment terms…" />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
          <Button disabled={message.trim().length < 5 || a.counter.isPending} onClick={() => a.counter.mutate({ quotationId: quote.id, items: Object.entries(prices).map(([rfqItemId, unitPrice]) => ({ rfqItemId, unitPrice })), message: message.trim() }, { onSuccess: () => setOpen(false) })}>
            {a.counter.isPending && <Loader2 className="animate-spin" />} Send counteroffer
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function Negotiation({ rfq, suppliers }: { rfq: RFQ; suppliers: { id: string; name: string }[] }) {
  const [supplierId, setSupplierId] = useState<string | undefined>(suppliers[0]?.id)
  const thread = useNegotiation(rfq.id, supplierId)
  const a = useRfqActions(rfq.id)
  const [msg, setMsg] = useState("")
  if (!suppliers.length) return null
  return (
    <Card>
      <CardHeader><CardTitle className="flex items-center gap-2 text-base"><MessageSquare className="size-4" /> Negotiation</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        <Select value={supplierId} onValueChange={setSupplierId}><SelectTrigger className="w-full" aria-label="Supplier"><SelectValue /></SelectTrigger><SelectContent>{suppliers.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent></Select>
        <div className="max-h-80 space-y-2 overflow-y-auto">
          {thread.isLoading && <Skeleton className="h-16" />}
          {thread.data?.length === 0 && <p className="text-sm text-muted-foreground">No messages yet.</p>}
          {thread.data?.map((m) => (
            <div key={m.id} className={cn("rounded-lg p-2.5 text-sm", m.side === "buyer" ? "ml-6 bg-accent" : "mr-6 bg-muted")}>
              <p className="text-xs font-medium">{m.author.name}</p>
              <p className="whitespace-pre-wrap">{m.message}</p>
              {m.counterOffer && <p className="mt-1 text-xs text-muted-foreground">Counteroffer on {m.counterOffer.length} item(s)</p>}
              <p className="mt-1 text-[11px] text-muted-foreground">{dateTime(m.createdAt)}</p>
            </div>
          ))}
        </div>
        {!["converted", "cancelled", "closed", "expired"].includes(rfq.status) && (
          <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (msg.trim() && supplierId) a.message.mutate({ supplierId, message: msg.trim() }, { onSuccess: () => setMsg("") }) }}>
            <Textarea rows={2} value={msg} onChange={(e) => setMsg(e.target.value)} aria-label="Message" placeholder="Message this supplier…" />
            <Button type="submit" size="icon" aria-label="Send" disabled={!msg.trim() || a.message.isPending}><Send /></Button>
          </form>
        )}
      </CardContent>
    </Card>
  )
}

export default function RfqDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const q = rfqs.useOne(id)
  const quotes = useQuotations(id)
  const a = useRfqActions(id)
  const router = useRouter()

  return (
    <QueryBoundary query={q}>
      {(r) => {
        const active = (quotes.data ?? []).filter((x) => ["submitted", "countered", "accepted"].includes(x.status))
        const bestTotal = active.length ? Math.min(...active.map((x) => x.total)) : undefined
        const bestPerItem = Object.fromEntries(r.items.map((it) => [it.id, Math.min(...active.map((x) => x.items.find((i) => i.rfqItemId === it.id)?.unitPrice ?? Infinity))]))
        const decided = ["accepted", "converted", "cancelled", "closed"].includes(r.status)
        return (
          <>
            <PageHeader
              title={<span className="flex flex-wrap items-center gap-2">{r.title} <StatusBadge status={r.status} /></span>}
              description={`${r.number} · ${r.branch.name} · quotes due ${date(r.expiresAt)}${r.requiredBy ? ` · delivery by ${date(r.requiredBy)}` : ""}`}
              actions={
                <Can permission={PERMISSIONS.rfqManage}>
                  {r.status === "draft" && <Button onClick={() => a.publish.mutate({ id: r.id })} disabled={a.publish.isPending}><Send /> Send to suppliers</Button>}
                  {r.purchaseOrderId && <Button asChild><Link href={`/account/purchase-orders/${r.purchaseOrderId}`}>View purchase order</Link></Button>}
                  {!decided && <ConfirmDialog title="Cancel RFQ?" description="Suppliers are notified that you're no longer accepting quotes." destructive confirmLabel="Cancel RFQ" reasonLabel="Reason" onConfirm={(reason) => a.cancel.mutateAsync({ id: r.id, body: { reason: reason! } })} trigger={<Button variant="ghost">Cancel RFQ</Button>} />}
                </Can>
              }
            />
            <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
              <div className="min-w-0 space-y-6 xl:col-span-2">
                <Card>
                  <CardHeader><CardTitle className="text-base">Quotation comparison</CardTitle></CardHeader>
                  <CardContent>
                    {quotes.isLoading ? <Skeleton className="h-48" /> : !quotes.data?.length ? <EmptyState title="No quotations yet" description={r.status === "draft" ? "Send the RFQ to start receiving quotes." : "Invited suppliers will respond before the deadline."} /> : (
                      <div className="overflow-x-auto">
                        <table className="w-full min-w-[640px] text-sm">
                          <thead>
                            <tr className="border-b">
                              <th className="p-2 text-left text-xs font-semibold uppercase text-muted-foreground">Item</th>
                              {quotes.data.map((x) => (
                                <th key={x.id} className="p-2 text-left align-top font-normal">
                                  {x.total === bestTotal && <span className="mb-1 inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700"><Trophy className="size-3" /> Lowest total</span>}
                                  <p className="flex items-center gap-1 font-semibold">{x.supplier.name} <VerifiedBadge verified={x.supplier.verified} label={false} /></p>
                                  <p className="text-xs text-muted-foreground">v{x.version} · <StatusBadge status={x.status} /></p>
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {r.items.map((it) => (
                              <tr key={it.id} className="border-b">
                                <th scope="row" className="p-2 text-left font-medium">{it.productName}<span className="block text-xs font-normal text-muted-foreground">{num(it.quantity)} {it.unit}</span></th>
                                {quotes.data!.map((x) => {
                                  const li = x.items.find((i) => i.rfqItemId === it.id)
                                  return <td key={x.id} className={cn("p-2 align-top tabular-nums", li && li.unitPrice === bestPerItem[it.id] && "bg-emerald-50/60")}>{li ? <><b>{money(li.unitPrice)}</b><span className="block text-xs text-muted-foreground">MOQ {num(li.minQty)} · {li.leadTimeDays}d · tax {li.taxRate}%</span></> : <span className="text-muted-foreground">Not quoted</span>}</td>
                                })}
                              </tr>
                            ))}
                            {[
                              ["Total (incl. tax)", (x: Quotation) => <b className="tabular-nums">{money(x.total)}</b>],
                              ["Delivery", (x: Quotation) => `${x.deliveryDays} days`],
                              ["Payment terms", (x: Quotation) => x.paymentTerms],
                              ["Valid until", (x: Quotation) => date(x.validUntil)],
                              ["Terms", (x: Quotation) => <span className="text-xs text-muted-foreground">{x.commercialTerms ?? "—"}</span>],
                            ].map(([label, render]) => (
                              <tr key={label as string} className="border-b">
                                <th scope="row" className="bg-muted/30 p-2 text-left text-xs font-medium text-muted-foreground">{label as string}</th>
                                {quotes.data!.map((x) => <td key={x.id} className="p-2 align-top">{(render as (x: Quotation) => React.ReactNode)(x)}</td>)}
                              </tr>
                            ))}
                            {!decided && (
                              <tr>
                                <th className="p-2" />
                                {quotes.data.map((x) => (
                                  <td key={x.id} className="p-2">
                                    {["submitted", "countered"].includes(x.status) && new Date(x.validUntil) >= new Date() && (
                                      <Can permission={PERMISSIONS.rfqManage}>
                                        <div className="flex flex-wrap gap-1">
                                          <ConfirmDialog title={`Accept ${x.supplier.name}'s quotation?`} description={`A purchase order for ${money(x.total)} is created at the quoted prices and routed through your approval rules.`} confirmLabel="Accept & create PO" onConfirm={() => a.accept.mutateAsync({ quotationId: x.id }, { onSuccess: (res) => router.push(`/account/purchase-orders/${res.purchaseOrder.id}`) })} trigger={<Button size="sm"><Check /> Accept</Button>} />
                                          <CounterDialog rfq={r} quote={x} />
                                          <ConfirmDialog title="Reject quotation?" destructive confirmLabel="Reject" reasonLabel="Reason (shared with supplier)" onConfirm={(reason) => a.reject.mutateAsync({ quotationId: x.id, reason: reason! })} trigger={<Button size="sm" variant="ghost"><X /></Button>} />
                                        </div>
                                      </Can>
                                    )}
                                  </td>
                                ))}
                              </tr>
                            )}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader><CardTitle className="text-base">Requirements</CardTitle></CardHeader>
                  <CardContent className="space-y-2 text-sm">
                    <p><span className="text-muted-foreground">Deliver to:</span> {r.deliveryLocation}</p>
                    {r.deliveryRequirements && <p><span className="text-muted-foreground">Delivery:</span> {r.deliveryRequirements}</p>}
                    {r.paymentTermsPreferred && <p><span className="text-muted-foreground">Preferred terms:</span> {r.paymentTermsPreferred}</p>}
                    <p><span className="text-muted-foreground">Suppliers:</span> {r.openToAllVerified ? "Open to all verified suppliers" : r.invitedSuppliers.map((s) => `${s.name}${s.responded ? " ✓" : ""}`).join(", ")}</p>
                    {r.attachments.length > 0 && <div className="flex flex-wrap gap-2">{r.attachments.map((f) => <a key={f.id} href={safeHref(f.url) ?? "#"} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded border px-2 py-1 text-xs hover:bg-muted"><Paperclip className="size-3" /> {f.name}</a>)}</div>}
                  </CardContent>
                </Card>
              </div>
              <Negotiation rfq={r} suppliers={(quotes.data ?? []).map((x) => ({ id: x.supplier.id, name: x.supplier.name }))} />
            </div>
          </>
        )
      }}
    </QueryBoundary>
  )
}
