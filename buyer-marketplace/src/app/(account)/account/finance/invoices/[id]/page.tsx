"use client"

import { Suspense, use } from "react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { CheckCircle2, Clock, Download, Mail, XCircle } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Can } from "@/components/common/can"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { QueryBoundary } from "@/components/common/states"
import { invoices } from "@/features/finance/api"
import { PayDialog } from "@/features/finance/pay-dialog"
import { downloadInvoice } from "@/features/orders/api"
import { errorMessage } from "@/lib/api/errors"
import { date, dateTime, money, num } from "@/lib/format"
import { PERMISSIONS } from "@/lib/permissions"

/** Banner after returning from the payment gateway (?payment=success|pending|failed). */
function PaymentBanner() {
  const status = useSearchParams().get("payment")
  if (!status) return null
  const ok = status === "success"
  const Icon = ok ? CheckCircle2 : status === "failed" ? XCircle : Clock
  return (
    <div role="status" className={`flex items-center gap-2 rounded-lg border p-3 text-sm ${ok ? "border-emerald-200 bg-emerald-50 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-100" : status === "failed" ? "border-destructive/30 bg-destructive/10 text-destructive" : "border-amber-200 bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-100"}`}>
      <Icon className="size-4 shrink-0" />
      {ok ? "Payment received. The paid bill has been emailed to you." : status === "failed" ? "The payment did not go through. You can try again." : "We're confirming your payment with the gateway. This page updates automatically."}
    </div>
  )
}

export default function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const q = invoices.useOne(id, { refetchInterval: (query) => (query.state.data && query.state.data.status !== "paid" && query.state.data.status !== "void" ? 15_000 : false) })
  return (
    <QueryBoundary query={q}>
      {(inv) => (
        <div className="space-y-6">
          <PageHeader
            title={`Invoice ${inv.number}`}
            description={`${inv.supplier?.name ?? "Supplier"} · issued ${date(inv.issuedAt)}`}
            actions={
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" onClick={() => downloadInvoice(inv.id, inv.number).catch((e) => toast.error(errorMessage(e)))}><Download /> Download PDF</Button>
                {inv.balance > 0 && inv.status !== "void" && <Can permission={PERMISSIONS.financeWrite}><PayDialog invoice={inv} trigger={<Button>Pay {money(inv.balance)}</Button>} /></Can>}
              </div>
            }
          />
          <Suspense><PaymentBanner /></Suspense>

          <div className="grid gap-6 lg:grid-cols-3">
            <Card className="lg:col-span-2">
              <CardHeader><CardTitle className="text-base">Items</CardTitle></CardHeader>
              <CardContent className="overflow-x-auto">
                <Table>
                  <TableHeader><TableRow><TableHead>Item</TableHead><TableHead>Batch</TableHead><TableHead className="text-right">Qty</TableHead><TableHead className="text-right">Rate</TableHead><TableHead className="text-right">VAT</TableHead><TableHead className="text-right">Amount</TableHead></TableRow></TableHeader>
                  <TableBody>
                    {(inv.lines ?? []).map((l, i) => (
                      <TableRow key={i}>
                        <TableCell className="font-medium">{l.description}</TableCell>
                        <TableCell className="text-xs text-muted-foreground">{l.batchNumbers?.join(", ") || "—"}</TableCell>
                        <TableCell className="text-right tabular-nums">{num(l.quantity)}{l.freeQty ? <span className="block text-xs text-muted-foreground">+{num(l.freeQty)} free</span> : null}</TableCell>
                        <TableCell className="text-right tabular-nums">{money(l.unitPrice)}</TableCell>
                        <TableCell className="text-right tabular-nums">{l.taxRate}%</TableCell>
                        <TableCell className="text-right font-medium tabular-nums">{money(l.total)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>

            <div className="space-y-6">
              <Card>
                <CardHeader><CardTitle className="flex items-center gap-2 text-base">Summary <StatusBadge status={inv.status} /></CardTitle></CardHeader>
                <CardContent className="space-y-2 text-sm">
                  {[["Subtotal", money(inv.subtotal)], ["Discount", `- ${money(inv.discount)}`], ["VAT", money(inv.tax)], ["Shipping", money(inv.shipping ?? 0)]].map(([k, v]) => <div key={k} className="flex justify-between"><span className="text-muted-foreground">{k}</span><span className="tabular-nums">{v}</span></div>)}
                  <div className="flex justify-between border-t pt-2 font-semibold"><span>Total</span><span className="tabular-nums">{money(inv.total)}</span></div>
                  <div className="flex justify-between"><span className="text-muted-foreground">Paid</span><span className="tabular-nums">{money(inv.paid)}</span></div>
                  {!!inv.credited && <div className="flex justify-between"><span className="text-muted-foreground">Credited</span><span className="tabular-nums">{money(inv.credited)}</span></div>}
                  <div className="flex justify-between font-semibold"><span>Balance due</span><span className="tabular-nums">{money(inv.balance)}</span></div>
                  {inv.balance > 0 && <p className="text-xs text-muted-foreground">Due {date(inv.dueAt)}</p>}
                </CardContent>
              </Card>
              <Card>
                <CardContent className="space-y-2 pt-6 text-sm">
                  {inv.order && <p><span className="text-muted-foreground">Order</span> <Link className="font-medium hover:underline" href={`/account/orders/${inv.order.id}`}>{inv.order.number}</Link></p>}
                  {inv.emailedAt && <p className="flex items-center gap-1.5 text-muted-foreground"><Mail className="size-4" /> Bill emailed {dateTime(inv.emailedAt)}</p>}
                </CardContent>
              </Card>
            </div>
          </div>
        </div>
      )}
    </QueryBoundary>
  )
}
