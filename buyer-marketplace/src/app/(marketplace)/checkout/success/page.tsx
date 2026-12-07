"use client"

import { Suspense } from "react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { CheckCircle2, Clock } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { ErrorState } from "@/components/common/states"
import { StatusBadge } from "@/components/common/status-badge"
import { SessionGate } from "@/features/auth/session-gate"
import { useApiQuery } from "@/lib/api/resource"
import { money } from "@/lib/format"
import { isPaymentRedirect } from "@/lib/safe-url"
import type { CheckoutResult } from "@/types/domain"

function Result() {
  const id = useSearchParams().get("checkout")
  const q = useApiQuery<CheckoutResult>(["checkout-result", id], `/buyer/checkout/${id}/result`, undefined, { enabled: !!id })
  if (!id) return <ErrorState error={new Error("Missing checkout reference")} />
  if (q.isPending) return (
    <Card className="mx-auto max-w-2xl items-center gap-5 p-8" aria-busy="true">
      <Skeleton className="size-12 rounded-full" /><Skeleton className="h-7 w-64" /><Skeleton className="h-4 w-48" />
      <div className="w-full space-y-2">{Array.from({ length: 2 }).map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}</div>
    </Card>
  )
  if (q.error || !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  const r = q.data
  const pending = r.status !== "placed"
  return (
    <Card className="mx-auto max-w-2xl gap-5 p-8 text-center">
      {pending ? <Clock className="mx-auto size-12 text-amber-600" /> : <CheckCircle2 className="mx-auto size-12 text-emerald-600" />}
      <div>
        <h1 className="text-2xl font-semibold">{r.status === "pending_approval" ? "Submitted for internal approval" : r.status === "awaiting_payment" ? "Awaiting payment confirmation" : r.status === "cancelled" ? "Order cancelled" : "Order placed"}</h1>
        <p className="mt-1 text-muted-foreground">Purchase order <b>{r.purchaseOrderNumber}</b> · {money(r.total)}</p>
      </div>
      <ul className="divide-y rounded-lg border text-left text-sm">
        {r.orders.map((o) => (
          <li key={o.id} className="flex items-center justify-between gap-2 px-4 py-3">
            <span><Link href={`/account/orders/${o.id}`} className="font-medium hover:underline">{o.number}</Link><span className="block text-xs text-muted-foreground">{o.supplierName}</span></span>
            <span className="flex items-center gap-2 tabular-nums">{money(o.total)} <StatusBadge status={o.status} /></span>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap justify-center gap-2">
        {/* Online payment not completed yet (e.g. the gateway page was closed, or an approval-held order was released). */}
        {r.status === "awaiting_payment" && isPaymentRedirect(r.payment?.redirectUrl) && <Button asChild><a href={r.payment.redirectUrl}>Continue to payment</a></Button>}
        <Button asChild variant={r.status === "awaiting_payment" && r.payment ? "outline" : "default"}><Link href="/account/orders">Track orders</Link></Button>
        <Button asChild variant="outline"><Link href="/search">Continue shopping</Link></Button>
      </div>
    </Card>
  )
}

export default function CheckoutSuccessPage() {
  return <div className="mx-auto max-w-7xl px-4 py-10"><SessionGate><Suspense><Result /></Suspense></SessionGate></div>
}
