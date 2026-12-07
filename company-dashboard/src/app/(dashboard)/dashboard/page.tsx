"use client"

import { useState } from "react"
import Link from "next/link"
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import {
  AlertTriangle, Ban, CheckCircle2, Clock, FileWarning, Hourglass, Package, PackageCheck, Receipt, Repeat, ShoppingCart, TrendingUp, Users, Wallet,
} from "lucide-react"
import { PageHeader } from "@/components/common/page-header"
import { StatCard } from "@/components/common/stat-card"
import { StatusBadge } from "@/components/common/status-badge"
import { DateRangeFilter, rangeFromPreset, type RangeValue } from "@/components/common/date-range-filter"
import { ErrorState, EmptyState } from "@/components/common/states"
import { ChartCard, CHART_COLORS, tooltipStyle } from "@/components/charts/chart-card"
import { Card, CardContent, CardHeader, CardTitle, CardAction } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { useDashboardOverview } from "@/features/analytics/api"
import { compactMoney, date, humanize, money, num } from "@/lib/format"
import { useAuthStore } from "@/stores/auth-store"

export default function DashboardPage() {
  const [range, setRange] = useState<RangeValue>(rangeFromPreset("30d"))
  const q = useDashboardOverview(range)
  const user = useAuthStore((s) => s.user)
  const d = q.data
  const k = d?.kpis
  const loading = q.isLoading

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Welcome back${user ? `, ${user.name.split(" ")[0]}` : ""}`}
        description="Here's how your business is performing."
        actions={<DateRangeFilter value={range} onChange={setRange} />}
      />

      {q.error ? (
        <Card><ErrorState error={q.error} onRetry={() => q.refetch()} /></Card>
      ) : (
        <>
          <section aria-label="Sales" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Total sales" value={k ? money(k.totalSales.value) : ""} change={k?.totalSales.change} icon={TrendingUp} loading={loading} hint="vs previous period" />
            <StatCard label="Gross order value" value={k ? money(k.grossOrderValue.value) : ""} change={k?.grossOrderValue.change} icon={Receipt} loading={loading} />
            <StatCard label="Net revenue" value={k ? money(k.netRevenue.value) : ""} change={k?.netRevenue.change} icon={Wallet} loading={loading} hint="after commission & refunds" />
            <StatCard label="Outstanding invoices" value={k ? money(k.outstandingInvoices.value) : ""} icon={FileWarning} tone="warning" loading={loading} href="/finance?status=overdue" />
          </section>

          <section aria-label="Orders" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Total orders" value={num(k?.totalOrders.value)} change={k?.totalOrders.change} icon={ShoppingCart} loading={loading} href="/orders" />
            <StatCard label="Pending orders" value={num(k?.pendingOrders.value)} icon={Clock} tone="warning" loading={loading} href="/orders?status=pending" />
            <StatCard label="Completed orders" value={num(k?.completedOrders.value)} icon={CheckCircle2} tone="success" loading={loading} href="/orders?status=completed" />
            <StatCard label="Cancelled orders" value={num(k?.cancelledOrders.value)} icon={Ban} tone="danger" loading={loading} href="/orders?status=cancelled" />
          </section>

          <section aria-label="Catalog and customers" className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4 2xl:grid-cols-7">
            <StatCard label="Total products" value={num(k?.totalProducts.value)} icon={Package} loading={loading} href="/products" />
            <StatCard label="Active products" value={num(k?.activeProducts.value)} icon={PackageCheck} tone="success" loading={loading} href="/products?status=active" />
            <StatCard label="Pending approvals" value={num(k?.pendingProductApprovals.value)} icon={Hourglass} tone="warning" loading={loading} href="/products?status=pending_approval" />
            <StatCard label="Low-stock products" value={num(k?.lowStockProducts.value)} icon={AlertTriangle} tone="warning" loading={loading} href="/inventory/alerts?type=low_stock" />
            <StatCard label="Near-expiry batches" value={num(k?.nearExpiryBatches.value)} icon={AlertTriangle} tone="danger" loading={loading} href="/inventory/alerts?type=near_expiry" />
            <StatCard label="Total customers" value={num(k?.totalCustomers.value)} change={k?.totalCustomers.change} icon={Users} loading={loading} href="/customers" />
            <StatCard label="Repeat customers" value={num(k?.repeatCustomers.value)} icon={Repeat} loading={loading} />
          </section>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
            <ChartCard title="Sales trend" description="Gross vs net revenue" className="xl:col-span-2" loading={loading} empty={!d?.salesTrend.length}>
              <ResponsiveContainer>
                <AreaChart data={d?.salesTrend} margin={{ left: 0, right: 8, top: 8 }}>
                  <defs>
                    <linearGradient id="gross" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="var(--chart-1)" stopOpacity={0.25} /><stop offset="100%" stopColor="var(--chart-1)" stopOpacity={0} /></linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
                  <XAxis dataKey="date" tickFormatter={(v) => date(v, "dd MMM")} tickLine={false} axisLine={false} fontSize={12} minTickGap={24} />
                  <YAxis tickFormatter={(v) => compactMoney(v)} tickLine={false} axisLine={false} fontSize={12} width={70} />
                  <Tooltip {...tooltipStyle} formatter={(v) => money(Number(v))} labelFormatter={(l) => date(String(l))} />
                  <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
                  <Area type="monotone" dataKey="gross" name="Gross" stroke="var(--chart-1)" fill="url(#gross)" strokeWidth={2} />
                  <Area type="monotone" dataKey="net" name="Net" stroke="var(--chart-3)" fill="transparent" strokeWidth={2} />
                </AreaChart>
              </ResponsiveContainer>
            </ChartCard>

            <ChartCard title="Sales by category" loading={loading} empty={!d?.salesByCategory.length}>
              <ResponsiveContainer>
                <PieChart>
                  <Pie data={d?.salesByCategory} dataKey="revenue" nameKey="category" innerRadius={60} outerRadius={95} paddingAngle={2}>
                    {d?.salesByCategory.map((_, i) => <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />)}
                  </Pie>
                  <Tooltip {...tooltipStyle} formatter={(v) => money(Number(v))} />
                  <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
                </PieChart>
              </ResponsiveContainer>
            </ChartCard>
          </div>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <ChartCard title="Best-selling products" description="By revenue" loading={loading} empty={!d?.bestSellers.length}>
              <ResponsiveContainer>
                <BarChart data={d?.bestSellers} layout="vertical" margin={{ left: 8, right: 16 }}>
                  <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="var(--border)" />
                  <XAxis type="number" tickFormatter={(v) => compactMoney(v)} fontSize={12} tickLine={false} axisLine={false} />
                  <YAxis type="category" dataKey="name" width={130} fontSize={12} tickLine={false} axisLine={false} />
                  <Tooltip {...tooltipStyle} formatter={(v, n) => (n === "revenue" ? money(Number(v)) : num(Number(v)))} />
                  <Bar dataKey="revenue" name="revenue" fill="var(--chart-1)" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </ChartCard>
            <ChartCard title="Sales by region" loading={loading} empty={!d?.salesByRegion.length}>
              <ResponsiveContainer>
                <BarChart data={d?.salesByRegion} margin={{ right: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
                  <XAxis dataKey="region" fontSize={12} tickLine={false} axisLine={false} />
                  <YAxis tickFormatter={(v) => compactMoney(v)} fontSize={12} tickLine={false} axisLine={false} width={70} />
                  <Tooltip {...tooltipStyle} formatter={(v) => money(Number(v))} />
                  <Bar dataKey="revenue" name="Revenue" fill="var(--chart-2)" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </ChartCard>
          </div>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Top buyers</CardTitle>
                <CardAction><Button asChild variant="ghost" size="sm"><Link href="/customers?sort=-totalSpend">View all</Link></Button></CardAction>
              </CardHeader>
              <CardContent>
                {loading ? <Skeleton className="h-48" /> : !d?.topBuyers.length ? <EmptyState title="No buyers in this period" /> : (
                  <Table>
                    <TableHeader><TableRow><TableHead>Buyer</TableHead><TableHead className="text-right">Orders</TableHead><TableHead className="text-right">Revenue</TableHead></TableRow></TableHeader>
                    <TableBody>
                      {d.topBuyers.map((b) => (
                        <TableRow key={b.id}>
                          <TableCell><Link href={`/customers/${b.id}`} className="font-medium hover:underline">{b.name}</Link><p className="text-xs capitalize text-muted-foreground">{b.type}</p></TableCell>
                          <TableCell className="text-right tabular-nums">{num(b.orders)}</TableCell>
                          <TableCell className="text-right tabular-nums">{money(b.revenue)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Recent transactions</CardTitle>
                <CardAction><Button asChild variant="ghost" size="sm"><Link href="/finance/payments">View all</Link></Button></CardAction>
              </CardHeader>
              <CardContent>
                {loading ? <Skeleton className="h-48" /> : !d?.recentTransactions.length ? <EmptyState title="No transactions yet" /> : (
                  <Table>
                    <TableHeader><TableRow><TableHead>Reference</TableHead><TableHead className="hidden sm:table-cell">Type</TableHead><TableHead className="text-right">Amount</TableHead><TableHead>Status</TableHead></TableRow></TableHeader>
                    <TableBody>
                      {d.recentTransactions.map((t) => (
                        <TableRow key={t.id}>
                          <TableCell><p className="font-medium">{t.reference}</p><p className="text-xs text-muted-foreground">{t.party} · {date(t.createdAt)}</p></TableCell>
                          <TableCell className="hidden sm:table-cell">{humanize(t.type)}</TableCell>
                          <TableCell className={`text-right tabular-nums ${t.type === "refund" ? "text-destructive" : ""}`}>{t.type === "refund" ? "−" : ""}{money(t.amount)}</TableCell>
                          <TableCell><StatusBadge status={t.status} /></TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </div>
  )
}
