"use client"

import { Suspense, useState } from "react"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import { Download, Loader2 } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { PageHeader } from "@/components/common/page-header"
import { StatCard } from "@/components/common/stat-card"
import { DateRangeFilter, rangeFromPreset, type RangeValue } from "@/components/common/date-range-filter"
import { EmptyState, ErrorState } from "@/components/common/states"
import { ChartCard, CHART_COLORS, tooltipStyle } from "@/components/charts/chart-card"
import { Skeleton } from "@/components/ui/skeleton"
import { REPORTS, exportReport, useReport, type ReportKey, type ValueFormat } from "@/features/reports/api"
import { errorMessage } from "@/lib/api/errors"
import { compactMoney, date, money, num, pct } from "@/lib/format"
import { cn } from "@/lib/utils"

function fmt(v: unknown, f: ValueFormat) {
  if (v === null || v === undefined) return "—"
  if (f === "money") return money(Number(v))
  if (f === "number") return num(Number(v))
  if (f === "percent") return pct(Number(v))
  if (f === "date") return date(String(v))
  return String(v)
}

function Report() {
  const sp = useSearchParams()
  const router = useRouter()
  const pathname = usePathname()
  const key = (REPORTS.find((r) => r.key === sp.get("r"))?.key ?? "monthly-sales") as ReportKey
  const meta = REPORTS.find((r) => r.key === key)!
  const [range, setRange] = useState<RangeValue>(rangeFromPreset("90d"))
  const [exporting, setExporting] = useState(false)
  const q = useReport(key, { from: range.from, to: range.to })
  const d = q.data

  async function doExport(format: "csv" | "xlsx" | "pdf") {
    setExporting(true)
    try {
      await exportReport(key, { from: range.from, to: range.to, format })
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setExporting(false)
    }
  }

  const chartFormat = d?.chart.series[0]?.format ?? "number"
  const yFmt = (v: number) => (chartFormat === "money" ? compactMoney(v) : chartFormat === "percent" ? `${v}%` : num(v))
  const ChartEl = d?.chart.type === "bar" ? BarChart : d?.chart.type === "area" ? AreaChart : LineChart

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[240px_1fr]">
      <nav aria-label="Reports" className="lg:sticky lg:top-20 lg:self-start">
        <ul className="flex gap-1 overflow-x-auto lg:flex-col">
          {REPORTS.map((r) => (
            <li key={r.key}>
              <button
                type="button"
                onClick={() => router.replace(`${pathname}?r=${r.key}`)}
                aria-current={r.key === key ? "page" : undefined}
                className={cn("w-full whitespace-nowrap rounded-md px-3 py-2 text-left text-sm hover:bg-muted", r.key === key && "bg-accent font-medium text-accent-foreground")}
              >
                {r.title}
              </button>
            </li>
          ))}
        </ul>
      </nav>
      <div className="min-w-0 space-y-6">
        <PageHeader
          title={meta.title}
          description={meta.description}
          className="mb-0"
          actions={
            <>
              <DateRangeFilter value={range} onChange={setRange} />
              <DropdownMenu>
                <DropdownMenuTrigger asChild><Button variant="outline" disabled={exporting}>{exporting ? <Loader2 className="animate-spin" /> : <Download />} Download</Button></DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onClick={() => doExport("pdf")}>PDF</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => doExport("xlsx")}>Excel</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => doExport("csv")}>CSV</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          }
        />
        {q.error ? <Card><ErrorState error={q.error} onRetry={() => q.refetch()} /></Card> : (
          <>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {q.isLoading ? Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-24" />) : d?.summary.map((s) => <StatCard key={s.label} label={s.label} value={fmt(s.value, s.format)} change={s.change} />)}
            </div>
            <ChartCard title="Trend" loading={q.isLoading} empty={!d?.chart.data.length} height={300}>
              {d && (
                <ResponsiveContainer>
                  <ChartEl data={d.chart.data} margin={{ right: 8 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
                    <XAxis dataKey={d.chart.xKey} fontSize={12} tickLine={false} axisLine={false} minTickGap={20} />
                    <YAxis tickFormatter={yFmt} fontSize={12} tickLine={false} axisLine={false} width={70} />
                    <Tooltip {...tooltipStyle} formatter={(v, n) => fmt(v, d.chart.series.find((s) => s.label === n)?.format ?? "number")} />
                    <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
                    {d.chart.series.map((s, i) =>
                      d.chart.type === "bar" ? <Bar key={s.key} dataKey={s.key} name={s.label} fill={CHART_COLORS[i % 5]} radius={[4, 4, 0, 0]} />
                      : d.chart.type === "area" ? <Area key={s.key} dataKey={s.key} name={s.label} stroke={CHART_COLORS[i % 5]} fill={CHART_COLORS[i % 5]} fillOpacity={0.12} strokeWidth={2} />
                      : <Line key={s.key} dataKey={s.key} name={s.label} stroke={CHART_COLORS[i % 5]} strokeWidth={2} dot={false} />,
                    )}
                  </ChartEl>
                </ResponsiveContainer>
              )}
            </ChartCard>
            <Card className="py-0">
              <CardContent className="overflow-x-auto p-0">
                {q.isLoading ? <Skeleton className="m-4 h-48" /> : !d?.table.rows.length ? <EmptyState title="No data for this period" /> : (
                  <Table>
                    <TableHeader className="bg-muted/50">
                      <TableRow>{d.table.columns.map((c) => <TableHead key={c.key} className={cn("text-xs uppercase", (c.align === "right" || c.format !== "text") && c.format !== "date" && "text-right")}>{c.label}</TableHead>)}</TableRow>
                    </TableHeader>
                    <TableBody>
                      {d.table.rows.map((r, i) => (
                        <TableRow key={i}>
                          {d.table.columns.map((c) => <TableCell key={c.key} className={cn("tabular-nums", (c.align === "right" || c.format !== "text") && c.format !== "date" && "text-right")}>{fmt(r[c.key], c.format)}</TableCell>)}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
          </>
        )}
      </div>
    </div>
  )
}

export default function ReportsPage() {
  return <Suspense><Report /></Suspense>
}
