"use client"

import { useState } from "react"
import { useFieldArray } from "react-hook-form"
import { z } from "zod"
import { ArrowRightLeft, Loader2, Plus, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Form, FormLabel, FormMessage } from "@/components/ui/form"
import { TextField, TextareaField } from "@/components/form/fields"
import { BatchPicker, PickerField, WarehousePicker } from "@/components/shared/pickers"
import { useZodForm } from "@/hooks/use-zod-form"
import { transfers } from "./api"

const schema = z
  .object({
    fromWarehouseId: z.string().min(1, "Required"),
    toWarehouseId: z.string().min(1, "Required"),
    items: z.array(z.object({ batchId: z.string().min(1, "Select batch"), quantity: z.number({ error: "Required" }).int().min(1), max: z.number().optional() })).min(1, "Add at least one batch"),
    notes: z.string().optional(),
  })
  .refine((v) => v.fromWarehouseId !== v.toWarehouseId, { path: ["toWarehouseId"], message: "Must differ from source" })
  .refine((v) => v.items.every((i) => i.max === undefined || i.quantity <= i.max), { path: ["items"], message: "Quantity exceeds available stock" })

export function TransferDialog() {
  const [open, setOpen] = useState(false)
  const defaults = { fromWarehouseId: "", toWarehouseId: "", items: [{ batchId: "", quantity: undefined as unknown as number }], notes: "" }
  const form = useZodForm(schema, defaults)
  const items = useFieldArray({ control: form.control, name: "items" })
  const from = form.watch("fromWarehouseId")
  const create = transfers.useCreate({ success: "Transfer created", invalidate: ["batches", "stock-movements"], onSuccess: () => { setOpen(false); form.reset(defaults) } })

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button><ArrowRightLeft /> New transfer</Button></DialogTrigger>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader><DialogTitle>Stock transfer</DialogTitle></DialogHeader>
        <Form {...form}>
          <form
            noValidate
            className="space-y-4"
            onSubmit={form.handleSubmit((v) => create.mutate({ ...v, items: v.items.map(({ batchId, quantity }) => ({ batchId, quantity })) }))}
          >
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <PickerField control={form.control} name="fromWarehouseId" label="From warehouse" required render={(v, on) => <WarehousePicker value={v} onChange={(id) => { on(id); form.setValue("items", [{ batchId: "", quantity: undefined as unknown as number }]) }} />} />
              <PickerField control={form.control} name="toWarehouseId" label="To warehouse" required render={(v, on) => <WarehousePicker value={v} onChange={on} />} />
            </div>
            <div className="space-y-2">
              <FormLabel>Batches</FormLabel>
              {items.fields.map((f, i) => (
                <div key={f.id} className="grid grid-cols-[1fr_120px_auto] items-start gap-2">
                  <PickerField
                    control={form.control}
                    name={`items.${i}.batchId`}
                    render={(v, on) => <BatchPicker warehouseId={from || undefined} disabled={!from} value={v} onChange={(id, b) => { on(id); form.setValue(`items.${i}.max`, b?.available) }} />}
                  />
                  <TextField control={form.control} name={`items.${i}.quantity`} type="number" placeholder="Qty" />
                  <Button type="button" variant="ghost" size="icon" disabled={items.fields.length === 1} onClick={() => items.remove(i)} aria-label="Remove"><Trash2 /></Button>
                </div>
              ))}
              <FormMessage>{form.formState.errors.items?.message ?? form.formState.errors.items?.root?.message}</FormMessage>
              <Button type="button" variant="outline" size="sm" disabled={!from} onClick={() => items.append({ batchId: "", quantity: undefined as unknown as number })}><Plus /> Add batch</Button>
            </div>
            <TextareaField control={form.control} name="notes" label="Notes" rows={2} />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={create.isPending}>{create.isPending && <Loader2 className="animate-spin" />} Create transfer</Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  )
}
