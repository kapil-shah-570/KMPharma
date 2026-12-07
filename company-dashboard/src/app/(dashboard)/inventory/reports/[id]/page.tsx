"use client"

import { use } from "react"
import Link from "next/link"
import { toast } from "sonner"
import { Card, CardContent } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { QueryBoundary } from "@/components/common/states"
import { ExportButton } from "@/components/data-table/export-button"
import { downloadReport, stockReports } from "@/features/inventory/stock-levels"
import { errorMessage } from "@/lib/api/errors"
import { date, dateTime, num } from "@/lib/format"

export default function StockReportPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const q = stockReports.useOne(id)
  return (
    <QueryBoundary query={q}>
      {(r) => (
        <div className="space-y-6">
          <PageHeader
            title={`Reorder report · ${date(r.date)}`}
            description={`${r.counts.out} out of stock · ${r.counts.low} running low · generated ${dateTime(r.generatedAt)}${r.trigger === "manual" ? ` by ${r.generatedBy?.name ?? "staff"}` : " automatically"}`}
            actions={<ExportButton label="Download" onExport={(f) => downloadReport(r, f).catch((e) => { toast.error(errorMessage(e)) })} />}
          />
          <Card>
            <CardContent className="overflow-x-auto pt-6">
              {r.items?.length ? (
                <Table>
                  <TableHeader><TableRow><TableHead>Product</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Available</TableHead><TableHead className="text-right">Pending in orders</TableHead><TableHead className="text-right">On hand</TableHead><TableHead className="text-right">Threshold</TableHead><TableHead className="text-right">Suggested reorder</TableHead></TableRow></TableHeader>
                  <TableBody>
                    {r.items.map((i) => (
                      <TableRow key={i.productId}>
                        <TableCell><Link href={`/products/${i.productId}`} className="font-medium hover:underline">{i.name}</Link><p className="text-xs text-muted-foreground">{i.sku}{i.strength ? ` · ${i.strength}` : ""}</p></TableCell>
                        <TableCell><StatusBadge tone={i.level === "out" ? "danger" : "warning"} label={i.level === "out" ? "Out of stock" : "Low"} /></TableCell>
                        <TableCell className="text-right font-medium tabular-nums">{num(i.available)}</TableCell>
                        <TableCell className="text-right tabular-nums">{num(i.pendingOrders)}{i.openOrders ? <span className="block text-xs text-muted-foreground">{i.openOrders} order(s)</span> : null}</TableCell>
                        <TableCell className="text-right tabular-nums">{num(i.onHand)}</TableCell>
                        <TableCell className="text-right tabular-nums">{num(i.threshold)}</TableCell>
                        <TableCell className="text-right font-semibold tabular-nums">{num(i.suggestedReorder)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              ) : <p className="py-8 text-center text-sm text-muted-foreground">Every product was above its threshold on this day.</p>}
            </CardContent>
          </Card>
        </div>
      )}
    </QueryBoundary>
  )
}
