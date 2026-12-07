"use client"

import { useState } from "react"
import { Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { FileUpload } from "@/components/common/file-upload"
import { num } from "@/lib/format"
import type { BuyerOrder, FileRef } from "@/types/domain"
import { disputes, returns } from "./api"

const REASONS = ["Damaged in transit", "Short shipment", "Wrong product", "Near expiry / short shelf life", "Quality concern", "Temperature excursion", "Other"]

export function ReturnDialog({ order, trigger }: { order: BuyerOrder; trigger: React.ReactNode }) {
  const [open, setOpen] = useState(false)
  const [type, setType] = useState<"return" | "replacement">("return")
  const [lines, setLines] = useState<Record<string, { on: boolean; qty: number; reason: string; batch: string }>>({})
  const [files, setFiles] = useState<FileRef[]>([])
  const [notes, setNotes] = useState("")
  const create = returns.useCreate({ success: "Request submitted to the supplier", invalidate: ["orders"], onSuccess: () => setOpen(false) })
  const eligible = order.items.filter((i) => i.receivedQty > 0 || i.fulfilledQty > 0)
  const selected = Object.entries(lines).filter(([, l]) => l.on)
  const valid = selected.length > 0 && selected.every(([id, l]) => {
    const it = order.items.find((x) => x.id === id)!
    return l.qty > 0 && l.qty <= Math.max(it.receivedQty, it.fulfilledQty) && !!l.reason
  }) && files.length > 0

  const shipmentBatches = (itemId: string) => [...new Set(order.shipments.flatMap((s) => s.items.filter((x) => x.orderItemId === itemId).map((x) => x.batchNumber)))]

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader><DialogTitle>Return or replacement — {order.number}</DialogTitle><DialogDescription>Photo evidence is required. The supplier inspects returned goods before refunding or replacing.</DialogDescription></DialogHeader>
        <RadioGroup value={type} onValueChange={(v) => setType(v as typeof type)} className="flex gap-4">
          <label className="flex items-center gap-2 text-sm"><RadioGroupItem value="return" /> Return for refund / credit</label>
          <label className="flex items-center gap-2 text-sm"><RadioGroupItem value="replacement" /> Replacement</label>
        </RadioGroup>
        <div className="space-y-2">
          {eligible.map((i) => {
            const l = lines[i.id] ?? { on: false, qty: 1, reason: "", batch: "" }
            const set = (p: Partial<typeof l>) => setLines((x) => ({ ...x, [i.id]: { ...l, ...p } }))
            const max = Math.max(i.receivedQty, i.fulfilledQty)
            const batches = shipmentBatches(i.id)
            return (
              <div key={i.id} className="rounded-lg border p-3">
                <label className="flex items-center gap-2 text-sm font-medium"><Checkbox checked={l.on} onCheckedChange={(c) => set({ on: !!c })} /> {i.product.name} <span className="font-normal text-muted-foreground">(received {num(max)})</span></label>
                {l.on && (
                  <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <div className="space-y-1"><Label className="text-xs">Quantity</Label><Input type="number" min={1} max={max} value={l.qty} onChange={(e) => set({ qty: Number(e.target.value) })} /></div>
                    <div className="space-y-1"><Label className="text-xs">Reason</Label>
                      <Select value={l.reason} onValueChange={(v) => set({ reason: v })}><SelectTrigger className="w-full"><SelectValue placeholder="Select" /></SelectTrigger><SelectContent>{REASONS.map((r) => <SelectItem key={r} value={r}>{r}</SelectItem>)}</SelectContent></Select>
                    </div>
                    <div className="space-y-1"><Label className="text-xs">Batch</Label>
                      <Select value={l.batch} onValueChange={(v) => set({ batch: v })}><SelectTrigger className="w-full"><SelectValue placeholder="Batch no." /></SelectTrigger><SelectContent>{batches.map((b) => <SelectItem key={b} value={b}>{b}</SelectItem>)}</SelectContent></Select>
                    </div>
                  </div>
                )}
              </div>
            )
          })}
          {eligible.length === 0 && <p className="text-sm text-muted-foreground">Nothing has been delivered on this order yet.</p>}
        </div>
        <div className="space-y-2"><Label>Photos / documents<span className="text-destructive">*</span></Label><FileUpload purpose="attachment" accept="image/*,.pdf" value={files} onChange={setFiles} /></div>
        <div className="space-y-2"><Label htmlFor="rn">Details</Label><Textarea id="rn" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
          <Button disabled={!valid || create.isPending} onClick={() => create.mutate({ orderId: order.id, type, notes: notes || undefined, attachmentIds: files.map((f) => f.id), items: selected.map(([orderItemId, l]) => ({ orderItemId, quantity: l.qty, reason: l.reason, batchNumber: l.batch || undefined })) })}>
            {create.isPending && <Loader2 className="animate-spin" />} Submit request
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function DisputeDialog({ order, trigger }: { order: BuyerOrder; trigger: React.ReactNode }) {
  const [open, setOpen] = useState(false)
  const [subject, setSubject] = useState("")
  const [description, setDescription] = useState("")
  const [files, setFiles] = useState<FileRef[]>([])
  const create = disputes.useCreate({ success: "Dispute opened. Marketplace support has been notified.", invalidate: ["orders"], onSuccess: () => setOpen(false) })
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Open a dispute — {order.number}</DialogTitle><DialogDescription>Use disputes for billing, delivery or fulfilment issues you couldn&apos;t resolve with {order.supplier.name}. Product quality concerns are also reported to regulatory compliance.</DialogDescription></DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1"><Label htmlFor="ds">Subject</Label><Input id="ds" value={subject} onChange={(e) => setSubject(e.target.value)} /></div>
          <div className="space-y-1"><Label htmlFor="dd">Describe the issue</Label><Textarea id="dd" rows={5} value={description} onChange={(e) => setDescription(e.target.value)} /></div>
          <FileUpload purpose="attachment" value={files} onChange={setFiles} label="Attach evidence" />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
          <Button disabled={subject.trim().length < 5 || description.trim().length < 20 || create.isPending} onClick={() => create.mutate({ orderId: order.id, subject: subject.trim(), description: description.trim(), attachmentIds: files.map((f) => f.id) })}>
            {create.isPending && <Loader2 className="animate-spin" />} Open dispute
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
