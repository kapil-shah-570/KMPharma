"use client"

import { useState } from "react"
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { PageHeader } from "@/components/common/page-header"
import { StatCard } from "@/components/common/stat-card"
import { DateRangeFilter, rangeFromPreset, type RangeValue } from "@/components/common/date-range-filter"
import { ErrorState } from "@/components/common/states"
import { ChartCard, tooltipStyle } from "@/components/charts/chart-card"
import { usePerformance } from "@/features/admin/logistics"
import { num, pct } from "@/lib/format"

export default function PerformancePage() {
  const [range, setRange] = useState<RangeValue>(rangeFromPreset("90d"))
  const q = usePerformance({ from: range.from, to: range.to })
  const d = q.data
  return (
    <div className="space-y-6">
      <PageHeader title="Delivery performance" className="mb-0" actions={<DateRangeFilter value={range} onChange={setRange} />} />
      {q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="On-time delivery" value={pct(d?.onTimeRate)} loading={q.isLoading} tone="success" />
            <StatCard label="Avg transit" value={d ? `${d.avgTransitHours.toFixed(0)} h` : ""} loading={q.isLoading} />
            <StatCard label="Failed deliveries" value={pct(d?.failedRate)} loading={q.isLoading} tone="danger" />
            <StatCard label="Excursion rate (cold chain)" value={pct(d?.excursionRate)} loading={q.isLoading} tone="warning" />
          </div>
          <ChartCard title="On-time rate by week" loading={q.isLoading} empty={!d?.trend.length}>
            <ResponsiveContainer><LineChart data={d?.trend}><CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" /><XAxis dataKey="week" fontSize={12} tickLine={false} axisLine={false} /><YAxis unit="%" fontSize={12} tickLine={false} axisLine={false} width={44} /><Tooltip {...tooltipStyle} /><Line dataKey="onTimeRate" name="On time %" stroke="var(--chart-3)" strokeWidth={2} dot={false} /></LineChart></ResponsiveContainer>
          </ChartCard>
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <Card><CardHeader><CardTitle className="text-base">By partner</CardTitle></CardHeader><CardContent className="overflow-x-auto"><Table><TableHeader><TableRow><TableHead>Partner</TableHead><TableHead className="text-right">Shipments</TableHead><TableHead className="text-right">On time</TableHead><TableHead className="text-right">Failed</TableHead><TableHead className="text-right">Excursions</TableHead></TableRow></TableHeader><TableBody>{d?.byPartner.map((p) => <TableRow key={p.partner}><TableCell>{p.partner}</TableCell><TableCell className="text-right">{num(p.shipments)}</TableCell><TableCell className="text-right">{pct(p.onTimeRate)}</TableCell><TableCell className="text-right">{pct(p.failedRate)}</TableCell><TableCell className="text-right">{pct(p.excursionRate)}</TableCell></TableRow>)}</TableBody></Table></CardContent></Card>
            <Card><CardHeader><CardTitle className="text-base">By province</CardTitle></CardHeader><CardContent className="overflow-x-auto"><Table><TableHeader><TableRow><TableHead>Province</TableHead><TableHead className="text-right">Avg transit</TableHead><TableHead className="text-right">On time</TableHead></TableRow></TableHeader><TableBody>{d?.byProvince.map((p) => <TableRow key={p.province}><TableCell>{p.province}</TableCell><TableCell className="text-right">{p.avgTransitHours.toFixed(0)} h</TableCell><TableCell className="text-right">{pct(p.onTimeRate)}</TableCell></TableRow>)}</TableBody></Table></CardContent></Card>
          </div>
        </>
      )}
    </div>
  )
}
