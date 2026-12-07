"use client"

import { Suspense, useEffect, useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Textarea } from "@/components/ui/textarea"
import { PageHeader } from "@/components/common/page-header"
import { QueryBoundary, FormSkeleton } from "@/components/common/states"
import { orders } from "@/features/orders/api"
import { goodsReceipts } from "@/features/purchase-orders/api"
import { num } from "@/lib/format"

interface Row { orderItemId: string; productName: string; shipped: number; received: number; rejected: number; batchNumber: string; expiresAt: string; reason: string }

function GRNForm() {
  const sp = useSearchParams()
  const router = useRouter()
  const orderId = sp.get("orderId") ?? ""
  const shipmentId = sp.get("shipmentId") ?? undefined
  const q = orders.useOne(orderId)
  const [rows, setRows] = useState<Row[]>([])
  const [addToInventory, setAdd] = useState(true)
  const [notes, setNotes] = useState("")
  const create = goodsReceipts.useCreate({ success: "Goods receipt recorded", invalidate: ["orders", "purchase-orders", "inventory"], onSuccess: () => router.push(`/account/orders/${orderId}`) })

  useEffect(() => {
    const o = q.data
    if (!o || rows.length) return
    const shipment = o.shipments.find((s) => s.id === shipmentId) ?? o.shipments.at(-1)
    setRows((shipment?.items ?? []).map((i) => ({ orderItemId: i.orderItemId, productName: i.productName, shipped: i.quantity, received: i.quantity, rejected: 0, batchNumber: i.batchNumber, expiresAt: i.expiresAt?.slice(0, 10) ?? "", reason: "" })))
  }, [q.data, shipmentId, rows.length])

  const set = (i: number, p: Partial<Row>) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...p } : x)))
  const valid = rows.length > 0 && rows.every((r) => r.received >= 0 && r.rejected >= 0 && r.rejected <= r.received && r.batchNumber && r.expiresAt && (r.rejected === 0 || r.reason.trim()))

  return (
    <QueryBoundary skeleton={<FormSkeleton />} query={q}>
      {(o) => (
        <>
          <PageHeader title="Record goods received" description={`${o.number} · ${o.supplier.name} · ${o.branch.name}`} />
          <Card>
            <CardHeader><CardTitle className="text-base">Received items</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader><TableRow><TableHead>Product</TableHead><TableHead className="text-right">Shipped</TableHead><TableHead>Received</TableHead><TableHead>Rejected</TableHead><TableHead>Batch</TableHead><TableHead>Expiry</TableHead><TableHead>Rejection reason</TableHead></TableRow></TableHeader>
                  <TableBody>
                    {rows.map((r, i) => (
                      <TableRow key={`${r.orderItemId}-${i}`}>
                        <TableCell className="font-medium">{r.productName}</TableCell>
                        <TableCell className="text-right tabular-nums">{num(r.shipped)}</TableCell>
                        <TableCell><Input type="number" min={0} className="w-24" aria-label="Received" value={r.received} onChange={(e) => set(i, { received: Number(e.target.value) })} /></TableCell>
                        <TableCell><Input type="number" min={0} className="w-24" aria-label="Rejected" value={r.rejected} onChange={(e) => set(i, { rejected: Number(e.target.value) })} /></TableCell>
                        <TableCell><Input className="w-32" aria-label="Batch number" value={r.batchNumber} onChange={(e) => set(i, { batchNumber: e.target.value })} /></TableCell>
                        <TableCell><Input type="date" className="w-40" aria-label="Expiry date" value={r.expiresAt} onChange={(e) => set(i, { expiresAt: e.target.value })} /></TableCell>
                        <TableCell><Input className="w-48" aria-label="Rejection reason" disabled={!r.rejected} value={r.reason} onChange={(e) => set(i, { reason: e.target.value })} placeholder="Damaged, short expiry…" /></TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              {rows.some((r) => r.received < r.shipped) && <p className="text-sm text-amber-700">Short receipt detected. The supplier is notified and the shortfall appears in invoice matching.</p>}
              <label className="flex items-center gap-2 text-sm"><Checkbox checked={addToInventory} onCheckedChange={(c) => setAdd(!!c)} /> Add accepted quantities to {o.branch.name} inventory</label>
              <div className="space-y-2"><Label htmlFor="gn">Notes</Label><Textarea id="gn" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
              <div className="flex justify-end gap-2">
                <Button variant="outline" onClick={() => router.back()}>Cancel</Button>
                <Button disabled={!valid || create.isPending} onClick={() => create.mutate({ orderId, shipmentId, addToInventory, notes: notes || undefined, items: rows.map((r) => ({ orderItemId: r.orderItemId, receivedQty: r.received, acceptedQty: r.received - r.rejected, rejectedQty: r.rejected, batchNumber: r.batchNumber, expiresAt: r.expiresAt, rejectionReason: r.reason || undefined })) })}>
                  {create.isPending && <Loader2 className="animate-spin" />} Save GRN
                </Button>
              </div>
            </CardContent>
          </Card>
        </>
      )}
    </QueryBoundary>
  )
}

export default function NewGRNPage() { return <Suspense><GRNForm /></Suspense> }
