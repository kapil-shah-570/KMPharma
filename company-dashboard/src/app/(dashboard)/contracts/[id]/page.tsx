"use client"

import { safeHref } from "@/lib/safe-url"
import { use } from "react"
import Link from "next/link"
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import { Paperclip, Pencil, RefreshCw, Send, XCircle } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Progress } from "@/components/ui/progress"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { QueryBoundary } from "@/components/common/states"
import { ConfirmDialog } from "@/components/common/confirm-dialog"
import { Can } from "@/components/common/can"
import { ChartCard, tooltipStyle } from "@/components/charts/chart-card"
import { contracts, useContractFulfilment } from "@/features/contracts/api"
import { compactMoney, date, money, num } from "@/lib/format"
import { PERMISSIONS } from "@/lib/permissions"

export default function ContractDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const q = contracts.useOne(id)
  const f = useContractFulfilment(id)
  const send = contracts.useAction("send", { success: "Sent to buyer for acceptance" })
  const terminate = contracts.useAction<{ reason: string }>("terminate", { success: "Contract terminated" })
  const renew = contracts.useAction<{ endsAt?: string }>("renew", { success: "Renewal created" })

  return (
    <QueryBoundary query={q}>
      {(c) => (
        <>
          <PageHeader
            title={<span className="flex flex-wrap items-center gap-2">{c.title} <StatusBadge status={c.status} /></span>}
            description={<>{c.number} · <Link href={`/customers/${c.customer.id}`} className="hover:underline">{c.customer.name}</Link> · {date(c.startsAt)} – {date(c.endsAt)}</>}
            actions={
              <Can permission={PERMISSIONS.contractsWrite}>
                {c.status === "draft" && <><Button asChild variant="outline"><Link href={`/contracts/${c.id}/edit`}><Pencil /> Edit</Link></Button><Button onClick={() => send.mutate({ id: c.id })} disabled={send.isPending}><Send /> Send to buyer</Button></>}
                {(c.status === "active" || c.status === "expired") && <ConfirmDialog title="Renew contract?" description="A new draft contract is created with the same products and pricing for the next term." confirmLabel="Create renewal" onConfirm={() => renew.mutateAsync({ id: c.id })} trigger={<Button variant="outline"><RefreshCw /> Renew</Button>} />}
                {c.status === "active" && <ConfirmDialog title="Terminate contract?" description="Contract pricing stops applying to new orders immediately." destructive confirmLabel="Terminate" reasonLabel="Reason" onConfirm={(reason) => terminate.mutateAsync({ id: c.id, body: { reason: reason! } })} trigger={<Button variant="destructive"><XCircle /> Terminate</Button>} />}
              </Can>
            }
          />
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
            <div className="space-y-6 xl:col-span-2">
              <Card>
                <CardHeader><CardTitle className="text-base">Fulfilment</CardTitle></CardHeader>
                <CardContent className="space-y-3">
                  {f.data && (
                    <>
                      <div className="flex flex-wrap items-end justify-between gap-2">
                        <div><p className="text-2xl font-semibold tabular-nums">{money(f.data.orderedValue)}</p><p className="text-xs text-muted-foreground">{num(f.data.orderedQty)} units ordered</p></div>
                        {f.data.commitment && <p className="text-sm">Commitment: <b>{f.data.commitment.type === "value" ? money(f.data.commitment.amount) : `${num(f.data.commitment.amount)} units`}</b></p>}
                      </div>
                      <Progress value={Math.min(f.data.progressPct, 100)} />
                      <p className="text-xs text-muted-foreground">{f.data.progressPct.toFixed(1)}% of commitment</p>
                    </>
                  )}
                </CardContent>
              </Card>
              <ChartCard title="Monthly purchases under contract" loading={f.isLoading} empty={!f.data?.monthly.length} height={220}>
                <ResponsiveContainer>
                  <BarChart data={f.data?.monthly}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
                    <XAxis dataKey="month" fontSize={12} tickLine={false} axisLine={false} />
                    <YAxis tickFormatter={(v) => compactMoney(v)} fontSize={12} tickLine={false} axisLine={false} width={64} />
                    <Tooltip {...tooltipStyle} formatter={(v) => money(Number(v))} />
                    <Bar dataKey="value" name="Value" fill="var(--chart-1)" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </ChartCard>
              <Card>
                <CardHeader><CardTitle className="text-base">Products</CardTitle></CardHeader>
                <CardContent className="overflow-x-auto">
                  <Table>
                    <TableHeader><TableRow><TableHead>Product</TableHead><TableHead className="text-right">Contract price</TableHead><TableHead className="text-right">Min qty</TableHead><TableHead className="text-right">Ordered</TableHead><TableHead className="text-right">Value</TableHead></TableRow></TableHeader>
                    <TableBody>
                      {c.items.map((i) => {
                        const p = f.data?.byProduct.find((b) => b.productId === i.productId)
                        return (
                          <TableRow key={i.productId}>
                            <TableCell className="font-medium">{i.productName}</TableCell>
                            <TableCell className="text-right tabular-nums">{money(i.unitPrice)}</TableCell>
                            <TableCell className="text-right tabular-nums">{num(i.minQty)}</TableCell>
                            <TableCell className="text-right tabular-nums">{num(p?.orderedQty)}</TableCell>
                            <TableCell className="text-right tabular-nums">{money(p?.orderedValue)}</TableCell>
                          </TableRow>
                        )
                      })}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>
              <Card>
                <CardHeader><CardTitle className="text-base">Orders under this contract</CardTitle></CardHeader>
                <CardContent>
                  {!f.data?.orders.length ? <p className="text-sm text-muted-foreground">No orders yet.</p> : (
                    <ul className="divide-y text-sm">
                      {f.data.orders.map((o) => (
                        <li key={o.id} className="flex items-center justify-between gap-2 py-2">
                          <Link href={`/orders/${o.id}`} className="font-medium hover:underline">{o.number}</Link>
                          <span className="text-muted-foreground">{date(o.placedAt)}</span>
                          <span className="tabular-nums">{money(o.total)}</span>
                          <StatusBadge status={o.status} />
                        </li>
                      ))}
                    </ul>
                  )}
                </CardContent>
              </Card>
            </div>
            <div className="space-y-6">
              <Card>
                <CardHeader><CardTitle className="text-base">Terms</CardTitle></CardHeader>
                <CardContent>
                  <dl className="space-y-3 text-sm">
                    <div className="flex justify-between"><dt className="text-muted-foreground">Payment terms</dt><dd>{c.paymentTerms ?? "—"}</dd></div>
                    <div className="flex justify-between"><dt className="text-muted-foreground">Auto-renew</dt><dd>{c.autoRenew ? "Yes" : "No"}</dd></div>
                    <div className="flex justify-between"><dt className="text-muted-foreground">Renewal reminder</dt><dd>{c.renewalReminderDays} days before end</dd></div>
                    <div className="flex justify-between"><dt className="text-muted-foreground">Commitment</dt><dd>{c.minimumCommitment ? (c.minimumCommitment.type === "value" ? money(c.minimumCommitment.amount) : `${num(c.minimumCommitment.amount)} units`) : "None"}</dd></div>
                  </dl>
                </CardContent>
              </Card>
              <Card>
                <CardHeader><CardTitle className="text-base">Documents</CardTitle></CardHeader>
                <CardContent>
                  {c.attachments.length === 0 ? <p className="text-sm text-muted-foreground">No documents attached.</p> : (
                    <ul className="space-y-1.5">
                      {c.attachments.map((a) => <li key={a.id}><a href={safeHref(a.url) ?? "#"} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-sm text-primary hover:underline"><Paperclip className="size-3.5" /> {a.name}</a></li>)}
                    </ul>
                  )}
                </CardContent>
              </Card>
            </div>
          </div>
        </>
      )}
    </QueryBoundary>
  )
}
