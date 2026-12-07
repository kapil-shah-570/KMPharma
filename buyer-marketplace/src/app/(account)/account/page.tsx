"use client"

import { useState } from "react"
import Link from "next/link"
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import { CheckCircle2, Clock, CreditCard, FileCheck2, FileWarning, Package, ShoppingBag, Wallet } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Progress } from "@/components/ui/progress"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { PageHeader } from "@/components/common/page-header"
import { StatCard } from "@/components/common/stat-card"
import { StatusBadge } from "@/components/common/status-badge"
import { DateRangeFilter, rangeFromPreset, type RangeValue } from "@/components/common/date-range-filter"
import { EmptyState, ErrorState } from "@/components/common/states"
import { ChartCard, tooltipStyle } from "@/components/charts/chart-card"
import { SupplierCard } from "@/components/marketplace/supplier-card"
import { useBuyerOverview } from "@/features/analytics/api"
import { useBulkAddToCart } from "@/features/cart/api"
import { compactMoney, date, money, num } from "@/lib/format"
import { useAuthStore } from "@/stores/auth-store"

export default function BuyerDashboard() {
  const [range, setRange] = useState<RangeValue>(rangeFromPreset("90d"))
  const q = useBuyerOverview(range)
  const { user, organization } = useAuthStore()
  const bulk = useBulkAddToCart()
  const d = q.data
  const k = d?.kpis
  const L = q.isLoading
  const creditUsedPct = k && k.creditLimit.value ? ((k.creditLimit.value - k.creditRemaining.value) / k.creditLimit.value) * 100 : 0

  return (
    <div className="space-y-6">
      <PageHeader title={`Hello${user ? `, ${user.name.split(" ")[0]}` : ""}`} description={organization?.legalName} actions={<><DateRangeFilter value={range} onChange={setRange} /><Button asChild><Link href="/search"><ShoppingBag /> Shop</Link></Button></>} />
      {q.error ? <Card><ErrorState error={q.error} onRetry={() => q.refetch()} /></Card> : (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Total purchases" value={money(k?.totalPurchases.value)} change={k?.totalPurchases.change} icon={Wallet} loading={L} hint="vs previous period" />
            <StatCard label="Total orders" value={num(k?.totalOrders.value)} change={k?.totalOrders.change} icon={Package} loading={L} href="/account/orders" />
            <StatCard label="Pending orders" value={num(k?.pendingOrders.value)} icon={Clock} tone="warning" loading={L} href="/account/orders?status=pending" />
            <StatCard label="Delivered orders" value={num(k?.deliveredOrders.value)} icon={CheckCircle2} tone="success" loading={L} href="/account/orders?status=delivered" />
            <StatCard label="Outstanding invoices" value={money(k?.outstandingInvoices.value)} icon={FileWarning} tone="warning" loading={L} href="/account/finance?status=outstanding" hint={k?.outstandingInvoices.overdue ? `${money(k.outstandingInvoices.overdue)} overdue` : undefined} />
            <StatCard label="Approved credit limit" value={money(k?.creditLimit.value)} icon={CreditCard} loading={L} href="/account/finance/credit" />
            <Card className="gap-2 p-4">
              <p className="text-sm text-muted-foreground">Remaining credit</p>
              {L ? <Skeleton className="h-7 w-24" /> : <p className="text-2xl font-semibold tabular-nums">{money(k?.creditRemaining.value)}</p>}
              <Progress value={creditUsedPct} className="h-1.5" aria-label="Credit used" />
              <p className="text-xs text-muted-foreground">{creditUsedPct.toFixed(0)}% used</p>
            </Card>
            <StatCard label="Awaiting approval" value={num(k?.pendingApprovals.value)} icon={FileCheck2} tone="warning" loading={L} href="/account/purchase-orders/approvals" />
          </div>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
            <ChartCard title="Monthly spending" className="xl:col-span-2" loading={L} empty={!d?.monthlySpending.length}>
              <ResponsiveContainer>
                <BarChart data={d?.monthlySpending}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
                  <XAxis dataKey="month" fontSize={12} tickLine={false} axisLine={false} />
                  <YAxis tickFormatter={(v) => compactMoney(v)} fontSize={12} tickLine={false} axisLine={false} width={70} />
                  <Tooltip {...tooltipStyle} formatter={(v) => money(Number(v))} />
                  <Bar dataKey="amount" name="Spend" fill="var(--chart-1)" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </ChartCard>
            <ChartCard title="Spend by supplier" loading={L} empty={!d?.spendBySupplier.length}>
              <ResponsiveContainer>
                <BarChart data={d?.spendBySupplier} layout="vertical" margin={{ left: 8 }}>
                  <XAxis type="number" tickFormatter={(v) => compactMoney(v)} fontSize={11} tickLine={false} axisLine={false} />
                  <YAxis type="category" dataKey="supplier" width={110} fontSize={11} tickLine={false} axisLine={false} />
                  <Tooltip {...tooltipStyle} formatter={(v) => money(Number(v))} />
                  <Bar dataKey="amount" name="Spend" fill="var(--chart-2)" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </ChartCard>
          </div>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <Card>
              <CardHeader><CardTitle className="text-base">Recent purchases</CardTitle><CardAction><Button asChild variant="ghost" size="sm"><Link href="/account/orders">View all</Link></Button></CardAction></CardHeader>
              <CardContent>
                {L ? <Skeleton className="h-48" /> : !d?.recentOrders.length ? <EmptyState title="No orders yet" action={<Button asChild size="sm"><Link href="/search">Start shopping</Link></Button>} /> : (
                  <Table>
                    <TableHeader><TableRow><TableHead>Order</TableHead><TableHead className="text-right">Total</TableHead><TableHead>Status</TableHead></TableRow></TableHeader>
                    <TableBody>
                      {d.recentOrders.map((o) => (
                        <TableRow key={o.id}>
                          <TableCell><Link href={`/account/orders/${o.id}`} className="font-medium hover:underline">{o.number}</Link><p className="text-xs text-muted-foreground">{o.supplierName} · {date(o.placedAt)}</p></TableCell>
                          <TableCell className="text-right tabular-nums">{money(o.total)}</TableCell>
                          <TableCell><StatusBadge status={o.status} /></TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
            <Card>
              <CardHeader><CardTitle className="text-base">Frequently ordered</CardTitle><CardAction><Button asChild variant="ghost" size="sm"><Link href="/account/reorder">Smart reorder</Link></Button></CardAction></CardHeader>
              <CardContent>
                {L ? <Skeleton className="h-48" /> : !d?.frequentProducts.length ? <EmptyState title="Order history will appear here" /> : (
                  <Table>
                    <TableHeader><TableRow><TableHead>Product</TableHead><TableHead className="text-right">Times</TableHead><TableHead className="text-right">Last price</TableHead><TableHead /></TableRow></TableHeader>
                    <TableBody>
                      {d.frequentProducts.map((p) => (
                        <TableRow key={p.productId}>
                          <TableCell><Link href={`/products/${p.slug}`} className="font-medium hover:underline">{p.name}</Link><p className="text-xs text-muted-foreground">{num(p.totalQty)} units total</p></TableCell>
                          <TableCell className="text-right tabular-nums">{num(p.timesOrdered)}</TableCell>
                          <TableCell className="text-right tabular-nums">{money(p.lastUnitPrice)}</TableCell>
                          <TableCell className="text-right"><Button size="sm" variant="outline" disabled={bulk.isPending} onClick={() => bulk.mutate([{ productId: p.productId, quantity: Math.max(1, Math.round(p.totalQty / p.timesOrdered)) }])}>Add</Button></TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
          </div>

          <section>
            <div className="mb-3 flex items-center justify-between"><h2 className="font-semibold">Favourite suppliers</h2><Button asChild variant="ghost" size="sm"><Link href="/account/suppliers">Manage</Link></Button></div>
            {L ? <Skeleton className="h-32" /> : !d?.favouriteSuppliers.length ? <Card><EmptyState title="No favourite suppliers yet" description="Save suppliers from their profile page." /></Card> : (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">{d.favouriteSuppliers.map((s) => <SupplierCard key={s.id} s={s} />)}</div>
            )}
          </section>
        </>
      )}
    </div>
  )
}
