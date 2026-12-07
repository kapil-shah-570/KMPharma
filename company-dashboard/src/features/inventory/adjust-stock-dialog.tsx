"use client"

import { useState } from "react"
import { z } from "zod"
import { Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Form } from "@/components/ui/form"
import { SelectField, TextField, TextareaField } from "@/components/form/fields"
import { useZodForm } from "@/hooks/use-zod-form"
import { num } from "@/lib/format"
import type { Batch } from "@/types/domain"
import { useAdjustStock } from "./api"

const TYPES = [
  { value: "increase", label: "Increase (count correction)" },
  { value: "decrease", label: "Decrease (count correction)" },
  { value: "damage", label: "Mark as damaged" },
  { value: "quarantine", label: "Move to quarantine" },
  { value: "release_quarantine", label: "Release from quarantine (QC passed)" },
  { value: "return", label: "Customer return received" },
] as const

export function AdjustStockDialog({ batch, trigger }: { batch: Batch; trigger: React.ReactNode }) {
  const [open, setOpen] = useState(false)
  const schema = z
    .object({
      type: z.enum(["increase", "decrease", "damage", "quarantine", "release_quarantine", "return"]),
      quantity: z.number({ error: "Required" }).int().min(1),
      reason: z.string().min(3, "Provide a reason for the audit trail"),
    })
    .refine((v) => !["decrease", "damage", "quarantine"].includes(v.type) || v.quantity <= batch.available, { path: ["quantity"], message: `Only ${batch.available} available` })
    .refine((v) => v.type !== "release_quarantine" || v.quantity <= batch.quarantined, { path: ["quantity"], message: `Only ${batch.quarantined} in quarantine` })
  const form = useZodForm(schema, { type: "decrease", quantity: undefined as unknown as number, reason: "" })
  const adjust = useAdjustStock()
  const blocked = batch.status === "recalled" || batch.status === "expired"

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Adjust batch {batch.batchNumber}</DialogTitle>
          <DialogDescription>
            {batch.product.name} · {batch.warehouse.name} — Available {num(batch.available)}, reserved {num(batch.reserved)}, quarantined {num(batch.quarantined)}
          </DialogDescription>
        </DialogHeader>
        {blocked ? (
          <p className="text-sm text-destructive">{batch.status === "recalled" ? "Recalled" : "Expired"} batches cannot be adjusted. Manage write-offs from the recall or alerts screen.</p>
        ) : (
          <Form {...form}>
            <form
              noValidate
              className="space-y-4"
              onSubmit={form.handleSubmit((v) => adjust.mutate({ ...v, batchId: batch.id }, { onSuccess: () => { setOpen(false); form.reset() } }))}
            >
              <SelectField control={form.control} name="type" label="Adjustment type" options={[...TYPES]} required />
              <TextField control={form.control} name="quantity" label="Quantity" type="number" required />
              <TextareaField control={form.control} name="reason" label="Reason" required rows={2} />
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
                <Button type="submit" disabled={adjust.isPending}>{adjust.isPending && <Loader2 className="animate-spin" />} Apply</Button>
              </DialogFooter>
            </form>
          </Form>
        )}
      </DialogContent>
    </Dialog>
  )
}
