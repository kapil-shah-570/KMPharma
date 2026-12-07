"use client"

import { useState } from "react"
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import {
  AlertOctagon, Ban, BadgeCheck, Building2, CheckCircle2, Clock, Coins, CreditCard, Gavel, Hospital, Package, PackageCheck,
  PackageX, RotateCcw, ShieldAlert, ShoppingCart, Store, TrendingUp, Users, Wallet, XCircle, Hourglass,
} from "lucide-react"
import { Card } from "@/components/ui/card"
import { PageHeader } from "@/components/common/page-header"
import { StatCard } from "@/components/common/stat-card"
import { DateRangeFilter, rangeFromPreset, type RangeValue } from "@/components/common/date-range-filter"
import { ErrorState } from "@/components/common/states"
import { ChartCard, CHART_COLORS, tooltipStyle } from "@/components/charts/chart-card"
import { useGlobalOverview } from "@/features/admin/dashboard"
import { compactMoney, money, num } from "@/lib/format"
import { PERMISSIONS } from "@/lib/permissions"
import { useCan } from "@/stores/auth-store"

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return <section aria-label={title}><h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</h2><div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">{children}</div></section>
}

export default function GlobalDashboard() {
  const [range, setRange] = useState<RangeValue>(rangeFromPreset("90d"))
  const q = useGlobalOverview(range)
  const can = useCan()
  const k = q.data?.kpis
  const d = q.data
  const L = q.isLoading
  const fin = can(PERMISSIONS.financeRead)

  return (
    <div className="space-y-6">
      <PageHeader title="Marketplace overview" description="Real-time health of sellers, buyers, catalogue, orders and money." actions={<DateRangeFilter value={range} onChange={setRange} />} />
      {q.error ? <Card><ErrorState error={q.error} onRetry={() => q.refetch()} /></Card> : (
        <>
          <Group title="Pharmaceutical companies">
            <StatCard label="Registered companies" value={num(k?.companies.value)} change={k?.companies.change} icon={Building2} loading={L} href="/companies" />
            <StatCard label="Verified" value={num(k?.verifiedCompanies.value)} icon={BadgeCheck} tone="success" loading={L} href="/companies?status=verified" />
            <StatCard label="Pending verification" value={num(k?.pendingCompanies.value)} icon={Hourglass} tone="warning" loading={L} href="/companies?status=pending" />
            <StatCard label="Suspended" value={num(k?.suspendedCompanies.value)} icon={Ban} tone="danger" loading={L} href="/companies?status=suspended" />
          </Group>
          <Group title="Buyers">
            <StatCard label="Total buyers" value={num(k?.buyers.value)} change={k?.buyers.change} icon={Users} loading={L} href="/buyers" />
            <StatCard label="Verified pharmacies" value={num(k?.verifiedPharmacies.value)} icon={Store} tone="success" loading={L} href="/buyers?status=verified&type=retail_pharmacy" />
            <StatCard label="Verified hospitals" value={num(k?.verifiedHospitals.value)} icon={Hospital} tone="success" loading={L} href="/buyers?status=verified&type=hospital" />
            <StatCard label="Pending returns" value={num(k?.pendingReturns.value)} icon={RotateCcw} tone="warning" loading={L} href="/recalls/returns" />
          </Group>
          <Group title="Catalogue">
            <StatCard label="Total products" value={num(k?.products.value)} icon={Package} loading={L} href="/products" />
            <StatCard label="Pending approval" value={num(k?.pendingProducts.value)} icon={Clock} tone="warning" loading={L} href="/products?status=pending_approval" />
            <StatCard label="Active products" value={num(k?.activeProducts.value)} icon={PackageCheck} tone="success" loading={L} href="/products?status=active" />
            <StatCard label="Restricted products" value={num(k?.restrictedProducts.value)} icon={PackageX} tone="danger" loading={L} href="/products?restricted=true" />
          </Group>
          <Group title="Orders & issues">
            <StatCard label="Total orders" value={num(k?.orders.value)} change={k?.orders.change} icon={ShoppingCart} loading={L} href="/orders" />
            <StatCard label="Completed" value={num(k?.completedOrders.value)} icon={CheckCircle2} tone="success" loading={L} href="/orders?status=completed" />
            <StatCard label="Cancelled" value={num(k?.cancelledOrders.value)} icon={XCircle} tone="danger" loading={L} href="/orders?status=cancelled" />
            <StatCard label="Open disputes" value={num(k?.openDisputes.value)} icon={Gavel} tone="warning" loading={L} href="/disputes?status=open" />
          </Group>
          {fin && (
            <Group title="Money">
              <StatCard label="Gross merchandise value" value={money(k?.gmv.value)} change={k?.gmv.change} icon={TrendingUp} loading={L} />
              <StatCard label="Platform revenue" value={money(k?.platformRevenue.value)} change={k?.platformRevenue.change} icon={Wallet} loading={L} href="/reports" />
              <StatCard label="Commission revenue" value={money(k?.commissionRevenue.value)} change={k?.commissionRevenue.change} icon={Coins} loading={L} href="/commissions/ledger" />
              <StatCard label="Outstanding settlements" value={money(k?.outstandingSettlements.value)} icon={Clock} tone="warning" loading={L} href="/finance/settlements" />
              <StatCard label="Payment transactions" value={num(k?.paymentTransactions.value)} icon={CreditCard} loading={L} href="/finance" />
              <StatCard label="Failed payments" value={num(k?.failedPayments.value)} icon={AlertOctagon} tone="danger" loading={L} href="/finance?status=failed" />
              <StatCard label="Open suspicious flags" value="View" icon={ShieldAlert} tone="danger" loading={L} href="/compliance/suspicious" />
            </Group>
          )}

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            {fin && (
              <ChartCard title="Monthly marketplace revenue" description="Commission, fees and subscriptions" loading={L} empty={!d?.revenue.length}>
                <ResponsiveContainer>
                  <BarChart data={d?.revenue}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
                    <XAxis dataKey="month" fontSize={12} tickLine={false} axisLine={false} />
                    <YAxis tickFormatter={(v) => compactMoney(v)} fontSize={12} tickLine={false} axisLine={false} width={70} />
                    <Tooltip {...tooltipStyle} formatter={(v) => money(Number(v))} />
                    <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
                    <Bar dataKey="commission" name="Commission" stackId="r" fill="var(--chart-1)" />
                    <Bar dataKey="fees" name="Transaction fees" stackId="r" fill="var(--chart-2)" />
                    <Bar dataKey="subscriptions" name="Subscriptions" stackId="r" fill="var(--chart-3)" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </ChartCard>
            )}
            <ChartCard title="Order growth" loading={L} empty={!d?.orderGrowth.length}>
              <ResponsiveContainer>
                <AreaChart data={d?.orderGrowth}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
                  <XAxis dataKey="month" fontSize={12} tickLine={false} axisLine={false} />
                  <YAxis fontSize={12} tickLine={false} axisLine={false} width={50} />
                  <Tooltip {...tooltipStyle} formatter={(v, n) => (n === "GMV" ? money(Number(v)) : num(Number(v)))} />
                  <Area type="monotone" dataKey="orders" name="Orders" stroke="var(--chart-1)" fill="var(--chart-1)" fillOpacity={0.15} strokeWidth={2} />
                </AreaChart>
              </ResponsiveContainer>
            </ChartCard>
            <ChartCard title="Seller & buyer growth" description="New verified participants" loading={L} empty={!d?.participantGrowth.length}>
              <ResponsiveContainer>
                <LineChart data={d?.participantGrowth}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
                  <XAxis dataKey="month" fontSize={12} tickLine={false} axisLine={false} />
                  <YAxis fontSize={12} tickLine={false} axisLine={false} width={40} />
                  <Tooltip {...tooltipStyle} />
                  <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
                  <Line dataKey="sellers" name="Sellers" stroke="var(--chart-1)" strokeWidth={2} dot={false} />
                  <Line dataKey="buyers" name="Buyers" stroke="var(--chart-3)" strokeWidth={2} dot={false} />
                </LineChart>
              </ResponsiveContainer>
            </ChartCard>
            <ChartCard title="Product category distribution" loading={L} empty={!d?.categoryDistribution.length}>
              <ResponsiveContainer>
                <PieChart>
                  <Pie data={d?.categoryDistribution} dataKey="products" nameKey="category" innerRadius={60} outerRadius={95} paddingAngle={2}>
                    {d?.categoryDistribution.map((_, i) => <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />)}
                  </Pie>
                  <Tooltip {...tooltipStyle} formatter={(v) => num(Number(v))} />
                  <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
                </PieChart>
              </ResponsiveContainer>
            </ChartCard>
            <ChartCard title="Geographic distribution" description="Participants by province" loading={L} empty={!d?.geography.length}>
              <ResponsiveContainer>
                <BarChart data={d?.geography}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
                  <XAxis dataKey="province" fontSize={11} tickLine={false} axisLine={false} interval={0} />
                  <YAxis fontSize={12} tickLine={false} axisLine={false} width={40} />
                  <Tooltip {...tooltipStyle} />
                  <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="buyers" name="Buyers" fill="var(--chart-2)" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="sellers" name="Sellers" fill="var(--chart-1)" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </ChartCard>
            {fin && (
              <ChartCard title="Transaction trends" description="Successful vs failed payments" loading={L} empty={!d?.transactions.length}>
                <ResponsiveContainer>
                  <LineChart data={d?.transactions}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
                    <XAxis dataKey="date" fontSize={11} tickLine={false} axisLine={false} minTickGap={24} />
                    <YAxis fontSize={12} tickLine={false} axisLine={false} width={40} />
                    <Tooltip {...tooltipStyle} />
                    <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
                    <Line dataKey="success" name="Successful" stroke="var(--chart-3)" strokeWidth={2} dot={false} />
                    <Line dataKey="failed" name="Failed" stroke="var(--chart-5)" strokeWidth={2} dot={false} />
                  </LineChart>
                </ResponsiveContainer>
              </ChartCard>
            )}
            {fin && (
              <ChartCard title="Platform commission trend" className="xl:col-span-2" loading={L} empty={!d?.revenue.length} height={240}>
                <ResponsiveContainer>
                  <AreaChart data={d?.revenue}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
                    <XAxis dataKey="month" fontSize={12} tickLine={false} axisLine={false} />
                    <YAxis tickFormatter={(v) => compactMoney(v)} fontSize={12} tickLine={false} axisLine={false} width={70} />
                    <Tooltip {...tooltipStyle} formatter={(v) => money(Number(v))} />
                    <Area type="monotone" dataKey="commission" name="Commission" stroke="var(--chart-1)" fill="var(--chart-1)" fillOpacity={0.15} strokeWidth={2} />
                  </AreaChart>
                </ResponsiveContainer>
              </ChartCard>
            )}
          </div>
        </>
      )}
    </div>
  )
}
