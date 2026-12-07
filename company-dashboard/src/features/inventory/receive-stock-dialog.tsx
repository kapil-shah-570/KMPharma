"use client"

import { useState } from "react"
import { z } from "zod"
import { Loader2, PackagePlus } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Form } from "@/components/ui/form"
import { CheckboxField, TextField } from "@/components/form/fields"
import { PickerField, ProductPicker, WarehousePicker } from "@/components/shared/pickers"
import { applyServerErrors, useZodForm } from "@/hooks/use-zod-form"
import { env } from "@/lib/env"
import { batches } from "./api"
import { format } from "date-fns"

const schema = z
  .object({
    productId: z.string().min(1, "Select a product"),
    warehouseId: z.string().min(1, "Select a warehouse"),
    batchNumber: z.string().min(1, "Required").regex(/^[A-Za-z0-9/._-]+$/, "Invalid batch number"),
    manufacturedAt: z.string().min(1, "Required"),
    expiresAt: z.string().min(1, "Required"),
    quantity: z.number({ error: "Required" }).int().min(1),
    costPrice: z.number().min(0).optional(),
    reference: z.string().optional(),
    quarantine: z.boolean(),
  })
  .refine((v) => v.expiresAt > v.manufacturedAt, { path: ["expiresAt"], message: "Expiry must be after manufacture date" })
  .refine((v) => v.manufacturedAt <= format(new Date(), "yyyy-MM-dd"), { path: ["manufacturedAt"], message: "Cannot be in the future" })
  .refine((v) => v.expiresAt > format(new Date(), "yyyy-MM-dd"), { path: ["expiresAt"], message: "Cannot receive expired stock" })

export function ReceiveStockDialog() {
  const [open, setOpen] = useState(false)
  const defaults = { productId: "", warehouseId: "", batchNumber: "", manufacturedAt: "", expiresAt: "", quantity: undefined as unknown as number, reference: "", quarantine: true }
  const form = useZodForm(schema, defaults)
  const create = batches.useCreate({ success: "Stock received", invalidate: ["stock-movements", "inventory-alerts", "products"], onSuccess: () => { setOpen(false); form.reset(defaults) } })

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button><PackagePlus /> Receive stock</Button></DialogTrigger>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader><DialogTitle>Receive stock (goods receipt)</DialogTitle></DialogHeader>
        <Form {...form}>
          <form noValidate className="space-y-4" onSubmit={form.handleSubmit((v) => create.mutate(v, { onError: (e) => applyServerErrors(e, form.setError as never) }))}>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <PickerField control={form.control} name="productId" label="Product" required render={(v, on) => <ProductPicker value={v} onChange={on} />} />
              <PickerField control={form.control} name="warehouseId" label="Warehouse" required render={(v, on) => <WarehousePicker value={v} onChange={on} />} />
              <TextField control={form.control} name="batchNumber" label="Batch / lot number" required />
              <TextField control={form.control} name="quantity" label="Quantity" type="number" required />
              <TextField control={form.control} name="manufacturedAt" label="Manufacturing date" type="date" required />
              <TextField control={form.control} name="expiresAt" label="Expiry date" type="date" required />
              <TextField control={form.control} name="costPrice" label={`Unit cost (${env.currency})`} type="number" />
              <TextField control={form.control} name="reference" label="GRN / invoice reference" />
            </div>
            <CheckboxField control={form.control} name="quarantine" label="Place in quarantine pending QC release" description="Quarantined stock is not sellable until released." />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={create.isPending}>{create.isPending && <Loader2 className="animate-spin" />} Receive</Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  )
}
