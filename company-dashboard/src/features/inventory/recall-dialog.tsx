"use client"

import { useState } from "react"
import { useFieldArray } from "react-hook-form"
import { z } from "zod"
import { Loader2, Plus, ShieldAlert, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Form, FormLabel, FormMessage } from "@/components/ui/form"
import { CheckboxField, SelectField, TextareaField } from "@/components/form/fields"
import { BatchPicker, PickerField, ProductPicker } from "@/components/shared/pickers"
import { useZodForm } from "@/hooks/use-zod-form"
import { recalls } from "./api"

const schema = z.object({
  productId: z.string().min(1, "Select a product"),
  batches: z.array(z.object({ id: z.string().min(1, "Select batch") })).min(1, "Add at least one batch"),
  reason: z.string().min(10, "Describe the reason (min 10 characters)"),
  severity: z.enum(["class_i", "class_ii", "class_iii"]),
  notifyBuyers: z.boolean(),
})

export function RecallDialog() {
  const [open, setOpen] = useState(false)
  const defaults = { productId: "", batches: [{ id: "" }], reason: "", severity: "class_ii" as const, notifyBuyers: true }
  const form = useZodForm(schema, defaults)
  const rows = useFieldArray({ control: form.control, name: "batches" })
  const productId = form.watch("productId")
  const create = recalls.useCreate({ success: "Recall initiated. Affected stock has been blocked.", invalidate: ["batches", "inventory-alerts", "products"], onSuccess: () => { setOpen(false); form.reset(defaults) } })

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button variant="destructive"><ShieldAlert /> Initiate recall</Button></DialogTrigger>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Initiate product recall</DialogTitle>
          <DialogDescription>Selected batches are immediately removed from sale and open orders are flagged. This is reported to marketplace compliance.</DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form noValidate className="space-y-4" onSubmit={form.handleSubmit((v) => create.mutate({ productId: v.productId, batchIds: v.batches.map((b) => b.id), reason: v.reason, severity: v.severity, notifyBuyers: v.notifyBuyers }))}>
            <PickerField control={form.control} name="productId" label="Product" required render={(v, on) => <ProductPicker value={v} onChange={(id) => { on(id); form.setValue("batches", [{ id: "" }]) }} />} />
            <div className="space-y-2">
              <FormLabel>Affected batches</FormLabel>
              {rows.fields.map((f, i) => (
                <div key={f.id} className="flex items-start gap-2">
                  <div className="flex-1">
                    <PickerField control={form.control} name={`batches.${i}.id`} render={(v, on) => <BatchPicker includeAll productId={productId || undefined} disabled={!productId} value={v} onChange={on} />} />
                  </div>
                  <Button type="button" variant="ghost" size="icon" disabled={rows.fields.length === 1} onClick={() => rows.remove(i)} aria-label="Remove"><Trash2 /></Button>
                </div>
              ))}
              <FormMessage>{form.formState.errors.batches?.message}</FormMessage>
              <Button type="button" variant="outline" size="sm" disabled={!productId} onClick={() => rows.append({ id: "" })}><Plus /> Add batch</Button>
            </div>
            <SelectField control={form.control} name="severity" label="Recall class" required options={[
              { value: "class_i", label: "Class I — serious health hazard" },
              { value: "class_ii", label: "Class II — temporary/reversible effects" },
              { value: "class_iii", label: "Class III — unlikely to cause harm" },
            ]} />
            <TextareaField control={form.control} name="reason" label="Reason" required rows={3} />
            <CheckboxField control={form.control} name="notifyBuyers" label="Notify all buyers who received these batches" />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
              <Button type="submit" variant="destructive" disabled={create.isPending}>{create.isPending && <Loader2 className="animate-spin" />} Initiate recall</Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  )
}
