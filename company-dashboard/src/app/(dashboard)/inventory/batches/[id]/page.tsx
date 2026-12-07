"use client"

import { use } from "react"
import Link from "next/link"
import { SlidersHorizontal } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { QueryBoundary } from "@/components/common/states"
import { Can } from "@/components/common/can"
import { DataTable } from "@/components/data-table/data-table"
import { batches, movements, useBatchTrace } from "@/features/inventory/api"
import { AdjustStockDialog } from "@/features/inventory/adjust-stock-dialog"
import { date, dateTime, humanize, num } from "@/lib/format"
import { PERMISSIONS } from "@/lib/permissions"
import { cn } from "@/lib/utils"
import type { Paginated } from "@/types/api"

export default function BatchDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const q = batches.useOne(id)
  const moves = movements.useList({ batchId: id, limit: 100, sort: "-createdAt" })
  const trace = useBatchTrace(id)
  const traceRows = trace.data ? ({ items: trace.data.orders, meta: { page: 1, limit: 100, total: trace.data.orders.length, totalPages: 1 } } as Paginated<{ id: string; number: string; buyer: string; quantity: number; shippedAt?: string }>) : undefined

  return (
    <QueryBoundary query={q}>
      {(b) => (
        <>
          <PageHeader
            title={<span className="flex items-center gap-2">Batch <span className="font-mono">{b.batchNumber}</span> <StatusBadge status={b.status} /></span>}
            description={<><Link href={`/products/${b.product.id}`} className="hover:underline">{b.product.name}</Link> · {b.warehouse.name}</>}
            actions={<Can permission={PERMISSIONS.inventoryWrite}><AdjustStockDialog batch={b} trigger={<Button><SlidersHorizontal /> Adjust stock</Button>} /></Can>}
          />
          <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-3 xl:grid-cols-7">
            {[
              ["On hand", b.quantity], ["Available", b.status === "available" ? b.available : 0], ["Reserved", b.reserved],
              ["Quarantined", b.quarantined], ["Damaged", b.damaged], ["Returned", b.returned],
            ].map(([l, v]) => (
              <Card key={l as string} className="gap-1 p-4"><p className="text-xs text-muted-foreground">{l}</p><p className="text-xl font-semibold tabular-nums">{num(v as number)}</p></Card>
            ))}
            <Card className="gap-1 p-4"><p className="text-xs text-muted-foreground">Expiry</p><p className={cn("text-xl font-semibold", b.daysToExpiry < 90 && "text-amber-700", b.daysToExpiry < 0 && "text-destructive")}>{date(b.expiresAt)}</p><p className="text-xs text-muted-foreground">Mfg {date(b.manufacturedAt)}</p></Card>
          </div>
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
            <Card>
              <CardHeader><CardTitle className="text-base">Stock movements</CardTitle></CardHeader>
              <CardContent>
                <DataTable
                  query={moves}
                  columns={[
                    { key: "d", header: "Date", cell: (m) => dateTime(m.createdAt) },
                    { key: "t", header: "Type", cell: (m) => humanize(m.type) },
                    { key: "q", header: "Qty", align: "right", cell: (m) => <span className={cn("tabular-nums", m.quantity < 0 ? "text-destructive" : "text-emerald-700")}>{m.quantity > 0 ? "+" : ""}{num(m.quantity)}</span> },
                    { key: "bal", header: "Balance", align: "right", cell: (m) => num(m.balanceAfter) },
                    { key: "ref", header: "Reference", hideOnMobile: true, cell: (m) => m.reference?.number ?? m.reason ?? "—" },
                    { key: "by", header: "By", hideOnMobile: true, cell: (m) => m.performedBy.name },
                  ]}
                  empty={{ title: "No movements" }}
                />
              </CardContent>
            </Card>
            <Card>
              <CardHeader><CardTitle className="text-base">Traceability — orders supplied from this batch</CardTitle></CardHeader>
              <CardContent>
                <DataTable
                  query={{ data: traceRows, isLoading: trace.isLoading, error: trace.error, refetch: trace.refetch }}
                  rowHref={(o) => `/orders/${o.id}`}
                  columns={[
                    { key: "n", header: "Order", cell: (o) => <span className="font-medium">{o.number}</span> },
                    { key: "b", header: "Buyer", cell: (o) => o.buyer },
                    { key: "q", header: "Qty", align: "right", cell: (o) => num(o.quantity) },
                    { key: "s", header: "Shipped", cell: (o) => date(o.shippedAt) },
                  ]}
                  empty={{ title: "Not yet supplied to any order" }}
                />
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </QueryBoundary>
  )
}
