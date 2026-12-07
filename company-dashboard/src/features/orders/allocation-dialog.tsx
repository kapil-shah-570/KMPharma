"use client"

import { useState } from "react"
import { Loader2, Plus, Trash2, Wand2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { BatchPicker } from "@/components/shared/pickers"
import { num } from "@/lib/format"
import type { Order } from "@/types/domain"
import { useOrderActions, useSaveAllocations } from "./api"

type Draft = Record<string, { batchId: string; label?: string; quantity: number; max?: number }[]>

/** Manual override of FEFO batch allocation. Only sellable batches are selectable. */
export function AllocationDialog({ order }: { order: Order }) {
  const [open, setOpen] = useState(false)
  const init = (): Draft =>
    Object.fromEntries(order.items.map((i) => [i.id, i.allocations.map((a) => ({ batchId: a.batchId, label: `${a.batchNumber} · exp ${a.expiresAt.slice(0, 10)}`, quantity: a.quantity }))]))
  const [draft, setDraft] = useState<Draft>(init)
  const save = useSaveAllocations(order.id)
  const { allocate } = useOrderActions()

  const need = (id: string) => {
    const i = order.items.find((x) => x.id === id)!
    return i.quantity + i.freeQty
  }
  const total = (id: string) => (draft[id] ?? []).reduce((s, a) => s + (a.quantity || 0), 0)
  const errors = order.items.filter((i) => total(i.id) !== need(i.id) || (draft[i.id] ?? []).some((a) => !a.batchId || (a.max !== undefined && a.quantity > a.max)))

  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (o) setDraft(init()) }}>
      <DialogTrigger asChild><Button variant="outline">Edit allocation</Button></DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Batch allocation</DialogTitle>
          <DialogDescription>FEFO is applied automatically. Override only when required (e.g. buyer requests a minimum remaining shelf life).</DialogDescription>
        </DialogHeader>
        <div className="flex justify-end">
          <Button variant="outline" size="sm" disabled={allocate.isPending} onClick={() => allocate.mutate({ id: order.id, body: { strategy: "fefo" } }, { onSuccess: () => setOpen(false) })}>
            {allocate.isPending ? <Loader2 className="animate-spin" /> : <Wand2 />} Re-run FEFO
          </Button>
        </div>
        <div className="space-y-4">
          {order.items.map((item) => {
            const rows = draft[item.id] ?? []
            const ok = total(item.id) === need(item.id)
            return (
              <div key={item.id} className="rounded-lg border p-3">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <p className="font-medium">{item.product.name}</p>
                  <p className={`text-sm tabular-nums ${ok ? "text-emerald-700" : "text-amber-700"}`}>Allocated {num(total(item.id))} / {num(need(item.id))}</p>
                </div>
                <div className="space-y-2">
                  {rows.map((r, idx) => (
                    <div key={idx} className="grid grid-cols-[1fr_100px_auto] gap-2">
                      <BatchPicker
                        productId={item.product.id}
                        value={r.batchId}
                        valueLabel={r.label}
                        onChange={(id, b) => setDraft((d) => ({ ...d, [item.id]: rows.map((x, j) => (j === idx ? { ...x, batchId: id, max: b?.available, label: b ? `${b.batchNumber} · exp ${b.expiresAt.slice(0, 10)}` : x.label } : x)) }))}
                      />
                      <Input type="number" min={1} aria-label="Quantity" value={r.quantity} onChange={(e) => setDraft((d) => ({ ...d, [item.id]: rows.map((x, j) => (j === idx ? { ...x, quantity: Number(e.target.value) } : x)) }))} />
                      <Button variant="ghost" size="icon" aria-label="Remove" onClick={() => setDraft((d) => ({ ...d, [item.id]: rows.filter((_, j) => j !== idx) }))}><Trash2 /></Button>
                    </div>
                  ))}
                  <Button variant="ghost" size="sm" onClick={() => setDraft((d) => ({ ...d, [item.id]: [...rows, { batchId: "", quantity: Math.max(need(item.id) - total(item.id), 0) }] }))}><Plus /> Add batch</Button>
                </div>
              </div>
            )
          })}
        </div>
        <DialogFooter>
          {errors.length > 0 && <p className="mr-auto text-sm text-amber-700">Each line must be fully allocated from valid batches.</p>}
          <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
          <Button
            disabled={errors.length > 0 || save.isPending}
            onClick={() =>
              save.mutate(
                { items: order.items.map((i) => ({ orderItemId: i.id, allocations: (draft[i.id] ?? []).map(({ batchId, quantity }) => ({ batchId, quantity })) })) },
                { onSuccess: () => setOpen(false) },
              )
            }
          >
            {save.isPending && <Loader2 className="animate-spin" />} Save allocation
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
