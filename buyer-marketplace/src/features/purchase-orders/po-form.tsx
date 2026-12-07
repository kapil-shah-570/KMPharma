"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { Loader2, Plus, Send, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { AsyncCombobox } from "@/components/shared/async-combobox"
import { branches } from "@/features/organization/api"
import { money } from "@/lib/format"
import type { MarketplaceProduct, PurchaseOrder } from "@/types/domain"
import { purchaseOrders } from "./api"

interface Line { productId: string; label?: string; supplier?: string; quantity: number; moq: number }

/** Quantities only — the server prices each line using the buyer's eligible price at save time. */
export function POForm({ po }: { po?: PurchaseOrder }) {
  const router = useRouter()
  const br = branches.useList({ status: "active", limit: 100 })
  const [branchId, setBranchId] = useState(po?.branch.id ?? "")
  const [requiredBy, setRequiredBy] = useState(po?.requiredBy?.slice(0, 10) ?? "")
  const [notes, setNotes] = useState(po?.notes ?? "")
  const [reason, setReason] = useState("")
  const [lines, setLines] = useState<Line[]>(po?.items.map((i) => ({ productId: i.productId, label: i.productName, supplier: i.supplierName, quantity: i.quantity, moq: 1 })) ?? [{ productId: "", quantity: 1, moq: 1 }])
  const done = (p: PurchaseOrder) => router.push(`/account/purchase-orders/${p.id}`)
  const create = purchaseOrders.useCreate({ success: (p) => (p.status === "pending_approval" ? "Submitted for approval" : "Draft saved"), onSuccess: done })
  const update = purchaseOrders.useUpdate({ success: (p) => `Saved as version ${p.version}`, onSuccess: done })
  const amending = !!po && po.status !== "draft"
  const valid = !!branchId && lines.length > 0 && lines.every((l) => l.productId && l.quantity >= l.moq) && new Set(lines.map((l) => l.productId)).size === lines.length && (!amending || reason.trim().length >= 5)
  const busy = create.isPending || update.isPending

  function save(submit: boolean) {
    const body = { branchId, requiredBy: requiredBy || undefined, notes: notes || undefined, items: lines.map((l) => ({ productId: l.productId, quantity: l.quantity })), submit, amendmentReason: amending ? reason.trim() : undefined }
    if (po) update.mutate({ id: po.id, body })
    else create.mutate(body)
  }

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
      <Card className="xl:col-span-2">
        <CardHeader><CardTitle className="text-base">Line items</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          {lines.map((l, i) => (
            <div key={i} className="grid grid-cols-1 items-start gap-2 sm:grid-cols-[1fr_120px_auto]">
              <div>
                <AsyncCombobox<MarketplaceProduct>
                  endpoint="/marketplace/products"
                  extraParams={{ purchasable: true }}
                  placeholder="Search eligible products…"
                  aria-label={`Product ${i + 1}`}
                  value={l.productId}
                  valueLabel={l.label}
                  toOption={(p) => ({ value: p.id, label: `${p.name} — ${p.supplier.name}`, hint: p.price.eligiblePrice !== undefined ? money(p.price.eligiblePrice) : p.packageSize, raw: p })}
                  onChange={(id, o) => setLines((x) => x.map((y, j) => (j === i ? { ...y, productId: id, label: o?.label, supplier: o?.raw?.supplier.name, moq: o?.raw?.minOrderQty ?? 1, quantity: Math.max(y.quantity, o?.raw?.minOrderQty ?? 1) } : y)))}
                />
                {l.quantity < l.moq && <p className="mt-1 text-xs text-destructive">Minimum order {l.moq}</p>}
              </div>
              <Input type="number" min={l.moq} aria-label="Quantity" value={l.quantity} onChange={(e) => setLines((x) => x.map((y, j) => (j === i ? { ...y, quantity: Number(e.target.value) } : y)))} />
              <Button variant="ghost" size="icon" aria-label="Remove line" disabled={lines.length === 1} onClick={() => setLines((x) => x.filter((_, j) => j !== i))}><Trash2 /></Button>
            </div>
          ))}
          <Button variant="outline" size="sm" onClick={() => setLines((x) => [...x, { productId: "", quantity: 1, moq: 1 }])}><Plus /> Add line</Button>
          <p className="text-xs text-muted-foreground">Unit prices are set by the marketplace from your eligible price list when you save, and re-confirmed when the PO is sent to suppliers.</p>
        </CardContent>
      </Card>
      <Card className="h-fit">
        <CardHeader><CardTitle className="text-base">Details</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label>Branch</Label>
            <Select value={branchId} onValueChange={setBranchId}><SelectTrigger className="w-full"><SelectValue placeholder="Select branch" /></SelectTrigger><SelectContent>{br.data?.items.map((b) => <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>)}</SelectContent></Select>
          </div>
          <div className="space-y-2"><Label htmlFor="rb">Required by</Label><Input id="rb" type="date" value={requiredBy} onChange={(e) => setRequiredBy(e.target.value)} /></div>
          <div className="space-y-2"><Label htmlFor="pn">Internal notes</Label><Textarea id="pn" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
          {amending && <div className="space-y-2"><Label htmlFor="ar">Reason for amendment<span className="text-destructive">*</span></Label><Textarea id="ar" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Shared with approvers and suppliers" /><p className="text-xs text-muted-foreground">Creates version {po!.version + 1}. Approved POs return to approval; suppliers are asked to accept the change.</p></div>}
          <div className="flex flex-col gap-2">
            {(!po || po.status === "draft") && <Button variant="outline" disabled={!valid || busy} onClick={() => save(false)}>{busy && <Loader2 className="animate-spin" />} Save draft</Button>}
            <Button disabled={!valid || busy} onClick={() => save(true)}>{busy ? <Loader2 className="animate-spin" /> : <Send />} {amending ? "Save amendment" : "Submit for approval"}</Button>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
