"use client"

import { Suspense, useState } from "react"
import Link from "next/link"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { ErrorState } from "@/components/common/states"
import { DataTable } from "@/components/data-table/data-table"
import { DataToolbar, opts } from "@/components/data-table/toolbar"
import { ExportButton } from "@/components/data-table/export-button"
import { settlements, useSettlement } from "@/features/finance/api"
import { useListParams } from "@/hooks/use-list-params"
import { date, money, pct } from "@/lib/format"

function SettlementSheet({ id, onClose }: { id: string | null; onClose: () => void }) {
  const q = useSettlement(id ?? undefined)
  const s = q.data
  return (
    <Sheet open={!!id} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-2xl">
        <SheetHeader>
          <SheetTitle>Settlement {s?.number}</SheetTitle>
          {s && <SheetDescription>{date(s.periodStart)} – {date(s.periodEnd)}</SheetDescription>}
        </SheetHeader>
        <div className="space-y-4 px-4 pb-6">
          {q.isLoading && <Skeleton className="h-64" />}
          {q.error && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
          {s && (
            <>
              <dl className="grid grid-cols-2 gap-3 rounded-lg border p-4 text-sm sm:grid-cols-3">
                {[["Gross sales", s.grossSales], ["Commission", -s.commission], ["Platform fees", -s.fees], ["Tax on fees", -s.tax], ["Refunds", -s.refunds], ["Net payout", s.netPayout]].map(([l, v]) => (
                  <div key={l as string}><dt className="text-muted-foreground">{l}</dt><dd className={`font-semibold tabular-nums ${(v as number) < 0 ? "text-destructive" : ""}`}>{money(v as number)}</dd></div>
                ))}
              </dl>
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader><TableRow><TableHead>Order</TableHead><TableHead className="text-right">Gross</TableHead><TableHead className="text-right">Rate</TableHead><TableHead className="text-right">Commission</TableHead><TableHead className="text-right">Fees</TableHead><TableHead className="text-right">Net</TableHead></TableRow></TableHeader>
                  <TableBody>
                    {s.lines.map((l) => (
                      <TableRow key={l.orderId}>
                        <TableCell><Link href={`/orders/${l.orderId}`} className="hover:underline">{l.orderNumber}</Link></TableCell>
                        <TableCell className="text-right tabular-nums">{money(l.grossAmount)}</TableCell>
                        <TableCell className="text-right tabular-nums">{pct(l.commissionRate)}</TableCell>
                        <TableCell className="text-right tabular-nums">{money(l.commission)}</TableCell>
                        <TableCell className="text-right tabular-nums">{money(l.fees + l.tax)}</TableCell>
                        <TableCell className="text-right font-medium tabular-nums">{money(l.net)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  )
}

function Settlements() {
  const { params, setParams } = useListParams({ sort: "-periodEnd" })
  const list = settlements.useList(params)
  const [open, setOpen] = useState<string | null>(null)
  return (
    <>
      <PageHeader title="Settlements" description="Marketplace payouts with commission and fee breakdown." />
      <DataToolbar params={params} setParams={setParams} searchPlaceholder="Search settlement number…" filters={[{ key: "status", label: "Status", options: opts(["pending", "processing", "paid", "on_hold"]) }]}>
        <ExportButton onExport={(f) => settlements.exportFile(params, f)} />
      </DataToolbar>
      <DataTable
        query={list}
        params={params}
        setParams={setParams}
        columns={[
          { key: "n", header: "Settlement", cell: (s) => <button type="button" className="font-medium text-primary hover:underline" onClick={() => setOpen(s.id)}>{s.number}</button> },
          { key: "p", header: "Period", cell: (s) => `${date(s.periodStart)} – ${date(s.periodEnd)}` },
          { key: "g", header: "Gross", align: "right", hideOnMobile: true, cell: (s) => money(s.grossSales) },
          { key: "c", header: "Commission", align: "right", hideOnMobile: true, cell: (s) => money(s.commission) },
          { key: "f", header: "Fees + tax", align: "right", hideOnMobile: true, cell: (s) => money(s.fees + s.tax) },
          { key: "r", header: "Refunds", align: "right", hideOnMobile: true, cell: (s) => money(s.refunds) },
          { key: "net", header: "Net payout", align: "right", cell: (s) => <b className="tabular-nums">{money(s.netPayout)}</b> },
          { key: "s", header: "Status", cell: (s) => <div><StatusBadge status={s.status} />{s.paidAt && <p className="text-xs text-muted-foreground">{date(s.paidAt)}</p>}</div> },
        ]}
        empty={{ title: "No settlements yet", description: "Settlements are generated on the marketplace payout cycle." }}
      />
      <SettlementSheet id={open} onClose={() => setOpen(null)} />
    </>
  )
}

export default function SettlementsPage() {
  return <Suspense><Settlements /></Suspense>
}
