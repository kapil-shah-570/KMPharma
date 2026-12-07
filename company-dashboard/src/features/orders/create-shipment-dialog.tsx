"use client"

import { useState } from "react"
import { z } from "zod"
import { Loader2, Truck } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Form, FormItem, FormLabel, FormMessage } from "@/components/ui/form"
import { Input } from "@/components/ui/input"
import { CheckboxField, SelectField, TextField, TextareaField } from "@/components/form/fields"
import { FileUpload } from "@/components/common/file-upload"
import { PickerField, WarehousePicker } from "@/components/shared/pickers"
import { useZodForm } from "@/hooks/use-zod-form"
import { deliveryPartners, shipments } from "@/features/logistics/api"
import { num } from "@/lib/format"
import type { FileRef, Order } from "@/types/domain"

/** Creates a (possibly partial) shipment for allocated order lines. */
export function CreateShipmentDialog({ order }: { order: Order }) {
  const [open, setOpen] = useState(false)
  const [docs, setDocs] = useState<FileRef[]>([])
  const remaining = order.items.map((i) => ({ id: i.id, name: i.product.name, max: i.quantity + i.freeQty - i.fulfilledQty }))
  const [qty, setQty] = useState<Record<string, number>>(() => Object.fromEntries(remaining.map((r) => [r.id, r.max])))
  const partners = deliveryPartners.useList({ status: "active", limit: 100 }, { enabled: open })

  const schema = z.object({
    warehouseId: z.string().min(1, "Select dispatch warehouse"),
    deliveryPartnerId: z.string().optional(),
    trackingNumber: z.string().optional(),
    coldChain: z.boolean(),
    notes: z.string().optional(),
  })
  const form = useZodForm(schema, { warehouseId: "", deliveryPartnerId: "", trackingNumber: "", coldChain: false, notes: "" })
  const create = shipments.useCreate({ success: "Shipment created", invalidate: ["orders", "batches"], onSuccess: () => setOpen(false) })

  const lines = remaining.filter((r) => r.max > 0)
  const invalid = lines.some((l) => (qty[l.id] ?? 0) < 0 || (qty[l.id] ?? 0) > l.max) || lines.every((l) => !qty[l.id])

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button><Truck /> Create shipment</Button></DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Create shipment for {order.number}</DialogTitle>
          <DialogDescription>Ship all or part of the remaining quantity. Allocated batches are picked FEFO from the selected warehouse.</DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form
            noValidate
            className="space-y-4"
            onSubmit={form.handleSubmit((v) => {
              if (invalid) return
              create.mutate({
                orderId: order.id,
                warehouseId: v.warehouseId,
                deliveryPartnerId: v.deliveryPartnerId || undefined,
                trackingNumber: v.trackingNumber || undefined,
                coldChain: v.coldChain,
                notes: v.notes,
                documentIds: docs.map((d) => d.id),
                items: lines.filter((l) => qty[l.id] > 0).map((l) => ({ orderItemId: l.id, quantity: qty[l.id] })),
              })
            })}
          >
            <div className="space-y-2">
              <FormLabel>Quantities to ship</FormLabel>
              <div className="divide-y rounded-lg border">
                {lines.map((l) => (
                  <div key={l.id} className="flex items-center gap-3 p-2">
                    <span className="flex-1 text-sm">{l.name}<span className="block text-xs text-muted-foreground">Remaining {num(l.max)}</span></span>
                    <Input
                      type="number"
                      min={0}
                      max={l.max}
                      aria-label={`Quantity for ${l.name}`}
                      className="w-24"
                      value={qty[l.id] ?? 0}
                      onChange={(e) => setQty((q) => ({ ...q, [l.id]: Number(e.target.value) }))}
                    />
                  </div>
                ))}
              </div>
              {invalid && <FormMessage>Enter quantities between 0 and the remaining amount.</FormMessage>}
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <PickerField control={form.control} name="warehouseId" label="Dispatch warehouse" required render={(v, on) => <WarehousePicker value={v} onChange={on} />} />
              <SelectField control={form.control} name="deliveryPartnerId" label="Delivery partner" options={(partners.data?.items ?? []).map((p) => ({ value: p.id, label: `${p.name}${p.coldChainCapable ? " (cold chain)" : ""}` }))} placeholder="Own fleet / select…" />
              <TextField control={form.control} name="trackingNumber" label="Tracking / AWB number" />
              <CheckboxField control={form.control} name="coldChain" label="Cold-chain shipment (2–8°C)" className="self-end pb-2" />
            </div>
            <FormItem>
              <FormLabel>Delivery documents</FormLabel>
              <FileUpload purpose="attachment" value={docs} onChange={setDocs} label="Upload packing list, challan, temperature log…" />
            </FormItem>
            <TextareaField control={form.control} name="notes" label="Notes" rows={2} />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={create.isPending || invalid}>{create.isPending && <Loader2 className="animate-spin" />} Create shipment</Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  )
}
