"use client"

import { useFieldArray } from "react-hook-form"
import { z } from "zod"
import { addDays, format } from "date-fns"
import { Loader2, Send } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Form } from "@/components/ui/form"
import { TextField, TextareaField } from "@/components/form/fields"
import { PickerField, ProductPicker } from "@/components/shared/pickers"
import { useZodForm } from "@/hooks/use-zod-form"
import { env } from "@/lib/env"
import { money, num } from "@/lib/format"
import type { Quotation, RFQ } from "@/types/domain"
import { useSubmitQuotation } from "./api"

const schema = z.object({
  items: z.array(
    z.object({
      rfqItemId: z.string(),
      label: z.string(),
      productId: z.string().min(1, "Map to your product"),
      quantity: z.number({ error: "Required" }).int().min(1),
      unitPrice: z.number({ error: "Required" }).positive(),
      minQty: z.number({ error: "Required" }).int().min(1),
      taxRate: z.number().min(0).max(100),
      leadTimeDays: z.number({ error: "Required" }).int().min(0),
      notes: z.string().optional(),
    }),
  ),
  validUntil: z.string().min(1, "Required").refine((v) => v >= format(new Date(), "yyyy-MM-dd"), "Must be today or later"),
  deliveryDays: z.number({ error: "Required" }).int().min(0),
  paymentTerms: z.string().min(2, "Required"),
  commercialTerms: z.string().optional(),
})

/** Submits a new quotation version (initial quote or counteroffer). */
export function QuotationForm({ rfq, previous, onDone }: { rfq: RFQ; previous?: Quotation; onDone?: () => void }) {
  const submit = useSubmitQuotation(rfq.id)
  const form = useZodForm(schema, {
    items: rfq.items.map((i) => {
      const prev = previous?.items.find((p) => p.rfqItemId === i.id)
      return {
        rfqItemId: i.id,
        label: `${i.productName}${i.strength ? ` ${i.strength}` : ""} — ${num(i.quantity)} ${i.unit}`,
        productId: prev?.productId ?? i.productId ?? "",
        quantity: prev?.quantity ?? i.quantity,
        unitPrice: prev?.unitPrice ?? (undefined as unknown as number),
        minQty: prev?.minQty ?? i.quantity,
        taxRate: prev?.taxRate ?? 13,
        leadTimeDays: prev?.leadTimeDays ?? 7,
        notes: prev?.notes ?? "",
      }
    }),
    validUntil: previous?.validUntil.slice(0, 10) ?? format(addDays(new Date(), 14), "yyyy-MM-dd"),
    deliveryDays: previous?.deliveryDays ?? 7,
    paymentTerms: previous?.paymentTerms ?? "100% advance",
    commercialTerms: previous?.commercialTerms ?? "",
  })
  const items = useFieldArray({ control: form.control, name: "items" })
  const values = form.watch("items")
  const total = values.reduce((s, i) => s + (i.unitPrice || 0) * (i.quantity || 0) * (1 + (i.taxRate || 0) / 100), 0)

  return (
    <Form {...form}>
      <form
        noValidate
        className="space-y-5"
        onSubmit={form.handleSubmit((v) =>
          submit.mutate(
            { ...v, items: v.items.map(({ label: _l, ...rest }) => { void _l; return rest }) },
            { onSuccess: () => onDone?.() },
          ),
        )}
      >
        <div className="space-y-3">
          {items.fields.map((f, i) => (
            <div key={f.id} className="rounded-lg border p-3">
              <p className="mb-3 text-sm font-medium">{values[i]?.label}</p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
                <div className="sm:col-span-2">
                  <PickerField control={form.control} name={`items.${i}.productId`} label="Your product" required render={(v, on) => <ProductPicker value={v} onChange={(id, p) => { on(id); if (p && !form.getValues(`items.${i}.unitPrice`)) form.setValue(`items.${i}.unitPrice`, p.wholesalePrice) }} />} />
                </div>
                <TextField control={form.control} name={`items.${i}.quantity`} label="Qty" type="number" required />
                <TextField control={form.control} name={`items.${i}.unitPrice`} label={`Unit price (${env.currency})`} type="number" required />
                <TextField control={form.control} name={`items.${i}.minQty`} label="Min qty" type="number" required />
                <TextField control={form.control} name={`items.${i}.taxRate`} label="Tax %" type="number" />
                <TextField control={form.control} name={`items.${i}.leadTimeDays`} label="Lead time (days)" type="number" required />
                <TextField control={form.control} name={`items.${i}.notes`} label="Notes" className="sm:col-span-2 lg:col-span-5" />
              </div>
            </div>
          ))}
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <TextField control={form.control} name="validUntil" label="Valid until" type="date" required />
          <TextField control={form.control} name="deliveryDays" label="Delivery timeline (days)" type="number" required />
          <TextField control={form.control} name="paymentTerms" label="Payment terms" required placeholder="e.g. 30 days credit" />
        </div>
        <TextareaField control={form.control} name="commercialTerms" label="Commercial terms" rows={3} placeholder="Freight, insurance, returns, shelf life guarantees…" />
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-muted/50 p-3">
          <p className="text-sm">Quotation total (incl. tax): <b className="tabular-nums">{money(total)}</b></p>
          <Button type="submit" disabled={submit.isPending}>{submit.isPending ? <Loader2 className="animate-spin" /> : <Send />} {previous ? "Send counteroffer" : "Submit quotation"}</Button>
        </div>
      </form>
    </Form>
  )
}
