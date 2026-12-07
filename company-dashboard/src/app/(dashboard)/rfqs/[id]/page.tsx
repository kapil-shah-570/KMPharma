"use client"

import { safeHref } from "@/lib/safe-url"
import { use, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { CheckCircle2, Loader2, MessageSquare, Paperclip, Send, XCircle } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle, CardAction } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Textarea } from "@/components/ui/textarea"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { QueryBoundary, EmptyState } from "@/components/common/states"
import { ConfirmDialog } from "@/components/common/confirm-dialog"
import { Can } from "@/components/common/can"
import { QuotationForm } from "@/features/rfqs/quotation-form"
import { rfqs, useNegotiation, usePostNegotiation, useQuotations, useRfqActions } from "@/features/rfqs/api"
import { date, dateTime, money, num } from "@/lib/format"
import { PERMISSIONS } from "@/lib/permissions"
import { cn } from "@/lib/utils"
import type { RFQ } from "@/types/domain"

function Negotiation({ rfq }: { rfq: RFQ }) {
  const thread = useNegotiation(rfq.id)
  const post = usePostNegotiation(rfq.id)
  const [msg, setMsg] = useState("")
  const closed = ["converted", "rejected", "expired"].includes(rfq.status)
  return (
    <Card>
      <CardHeader><CardTitle className="flex items-center gap-2 text-base"><MessageSquare className="size-4" /> Negotiation</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        <div className="max-h-80 space-y-2 overflow-y-auto">
          {thread.data?.length === 0 && <p className="text-sm text-muted-foreground">No messages yet.</p>}
          {thread.data?.map((m) => (
            <div key={m.id} className={cn("rounded-lg p-2.5 text-sm", m.side === "seller" ? "ml-6 bg-accent" : "mr-6 bg-muted")}>
              <p className="text-xs font-medium">{m.author.name}{m.quotationVersion ? ` · re: quote v${m.quotationVersion}` : ""}</p>
              <p className="whitespace-pre-wrap">{m.message}</p>
              <p className="mt-1 text-[11px] text-muted-foreground">{dateTime(m.createdAt)}</p>
            </div>
          ))}
        </div>
        {!closed && (
          <Can permission={PERMISSIONS.rfqWrite}>
            <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (msg.trim()) post.mutate({ message: msg.trim() }, { onSuccess: () => setMsg("") }) }}>
              <Textarea rows={2} value={msg} onChange={(e) => setMsg(e.target.value)} placeholder="Message the buyer about terms…" aria-label="Negotiation message" />
              <Button type="submit" size="icon" aria-label="Send" disabled={!msg.trim() || post.isPending}>{post.isPending ? <Loader2 className="animate-spin" /> : <Send />}</Button>
            </form>
          </Can>
        )}
      </CardContent>
    </Card>
  )
}

export default function RfqDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const q = rfqs.useOne(id)
  const quotes = useQuotations(id)
  const { decline, withdraw, acceptPo } = useRfqActions()
  const [editing, setEditing] = useState(false)
  const router = useRouter()

  return (
    <QueryBoundary query={q}>
      {(r) => {
        const latest = quotes.data?.[0]
        const expired = r.status === "expired" || new Date(r.expiresAt) < new Date()
        const canQuote = !expired && ["open", "quoted", "negotiating"].includes(r.status)
        return (
          <>
            <PageHeader
              title={<span className="flex flex-wrap items-center gap-2">{r.title} <StatusBadge status={expired && r.status === "open" ? "expired" : r.status} /></span>}
              description={`${r.number} · ${r.buyer.name} · closes ${dateTime(r.expiresAt)}`}
              actions={
                <Can permission={PERMISSIONS.rfqWrite}>
                  {r.status === "open" && !expired && (
                    <ConfirmDialog title="Decline this RFQ?" confirmLabel="Decline" destructive reasonLabel="Reason (shared with buyer)" onConfirm={(reason) => decline.mutateAsync({ id: r.id, body: { reason: reason! } })} trigger={<Button variant="outline"><XCircle /> Decline</Button>} />
                  )}
                  {latest?.status === "submitted" && canQuote && (
                    <ConfirmDialog title="Withdraw quotation?" confirmLabel="Withdraw" onConfirm={() => withdraw.mutateAsync({ id: r.id })} trigger={<Button variant="outline">Withdraw quote</Button>} />
                  )}
                  {r.status === "accepted" && (
                    <ConfirmDialog
                      title="Accept purchase order?"
                      description="An order is created at the accepted quotation prices and stock is reserved."
                      confirmLabel="Accept & create order"
                      onConfirm={() => acceptPo.mutateAsync({ id: r.id }, { onSuccess: (o) => router.push(`/orders/${o.id}`) })}
                      trigger={<Button><CheckCircle2 /> Accept PO & create order</Button>}
                    />
                  )}
                </Can>
              }
            />
            <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
              <div className="space-y-6 xl:col-span-2">
                <Card>
                  <CardHeader><CardTitle className="text-base">Buyer requirements</CardTitle></CardHeader>
                  <CardContent className="space-y-4">
                    <div className="overflow-x-auto">
                      <Table>
                        <TableHeader><TableRow><TableHead>Product</TableHead><TableHead>Generic / strength</TableHead><TableHead className="text-right">Qty</TableHead><TableHead>Notes</TableHead></TableRow></TableHeader>
                        <TableBody>
                          {r.items.map((i) => (
                            <TableRow key={i.id}>
                              <TableCell className="font-medium">{i.productName}</TableCell>
                              <TableCell>{[i.genericName, i.strength].filter(Boolean).join(" · ") || "—"}</TableCell>
                              <TableCell className="text-right tabular-nums">{num(i.quantity)} {i.unit}</TableCell>
                              <TableCell className="text-sm text-muted-foreground">{i.notes ?? "—"}</TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                    <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-3">
                      <div><dt className="text-muted-foreground">Delivery location</dt><dd className="font-medium">{r.deliveryLocation}</dd></div>
                      <div><dt className="text-muted-foreground">Required by</dt><dd className="font-medium">{date(r.requiredBy)}</dd></div>
                      <div><dt className="text-muted-foreground">Buyer</dt><dd className="font-medium"><Link className="hover:underline" href={`/customers/${r.buyer.id}`}>{r.buyer.name}</Link> <span className="capitalize text-muted-foreground">({r.buyer.type})</span></dd></div>
                    </dl>
                    {r.attachments.length > 0 && (
                      <div className="flex flex-wrap gap-2">
                        {r.attachments.map((a) => <a key={a.id} href={safeHref(a.url) ?? "#"} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs hover:bg-muted"><Paperclip className="size-3" /> {a.name}</a>)}
                      </div>
                    )}
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">{latest ? `Your quotation (v${latest.version})` : "Submit quotation"}</CardTitle>
                    {latest && canQuote && !editing && <CardAction><Can permission={PERMISSIONS.rfqWrite}><Button size="sm" variant="outline" onClick={() => setEditing(true)}>Revise / counteroffer</Button></Can></CardAction>}
                  </CardHeader>
                  <CardContent>
                    {(!latest && canQuote) || editing ? (
                      <Can permission={PERMISSIONS.rfqWrite} fallback={<p className="text-sm text-muted-foreground">You don&apos;t have permission to submit quotations.</p>}>
                        <QuotationForm rfq={r} previous={latest} onDone={() => setEditing(false)} />
                        {editing && <Button variant="ghost" className="mt-2" onClick={() => setEditing(false)}>Cancel</Button>}
                      </Can>
                    ) : latest ? (
                      <div className="space-y-3">
                        <div className="flex flex-wrap items-center gap-3 text-sm">
                          <StatusBadge status={latest.status} />
                          <span>Valid until <b>{date(latest.validUntil)}</b></span>
                          <span>Delivery <b>{latest.deliveryDays} days</b></span>
                          <span>Payment <b>{latest.paymentTerms}</b></span>
                        </div>
                        <Table>
                          <TableHeader><TableRow><TableHead>Item</TableHead><TableHead className="text-right">Qty</TableHead><TableHead className="text-right">Unit</TableHead><TableHead className="text-right">MOQ</TableHead><TableHead className="text-right">Lead</TableHead></TableRow></TableHeader>
                          <TableBody>
                            {latest.items.map((i) => (
                              <TableRow key={i.rfqItemId}>
                                <TableCell>{r.items.find((x) => x.id === i.rfqItemId)?.productName}</TableCell>
                                <TableCell className="text-right tabular-nums">{num(i.quantity)}</TableCell>
                                <TableCell className="text-right tabular-nums">{money(i.unitPrice)}</TableCell>
                                <TableCell className="text-right tabular-nums">{num(i.minQty)}</TableCell>
                                <TableCell className="text-right">{i.leadTimeDays}d</TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                        <p className="text-right font-semibold">Total {money(latest.total)}</p>
                        {latest.commercialTerms && <p className="whitespace-pre-line text-sm text-muted-foreground">{latest.commercialTerms}</p>}
                      </div>
                    ) : (
                      <EmptyState title="This RFQ is closed" description="It expired or was closed before a quotation was submitted." />
                    )}
                  </CardContent>
                </Card>

                {quotes.data && quotes.data.length > 1 && (
                  <Card>
                    <CardHeader><CardTitle className="text-base">Quotation history</CardTitle></CardHeader>
                    <CardContent>
                      <ul className="divide-y text-sm">
                        {quotes.data.map((qt) => (
                          <li key={qt.id} className="flex items-center justify-between py-2">
                            <span>v{qt.version} · {dateTime(qt.createdAt)}</span>
                            <span className="flex items-center gap-2 tabular-nums">{money(qt.total)} <StatusBadge status={qt.status} /></span>
                          </li>
                        ))}
                      </ul>
                    </CardContent>
                  </Card>
                )}
              </div>
              <div className="space-y-6"><Negotiation rfq={r} /></div>
            </div>
          </>
        )
      }}
    </QueryBoundary>
  )
}
