"use client"

import { useState } from "react"
import { useFieldArray } from "react-hook-form"
import { format } from "date-fns"
import { Info, Loader2, Plus, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Form, FormLabel, FormMessage } from "@/components/ui/form"
import { SelectField, TextField, TextareaField } from "@/components/form/fields"
import { CustomerPicker, PickerField, ProductPicker } from "@/components/shared/pickers"
import { applyServerErrors, useZodForm } from "@/hooks/use-zod-form"
import { env } from "@/lib/env"
import type { PriceRule } from "@/types/domain"
import { priceRules } from "./api"
import { BUYER_CATEGORIES, RULE_TYPES, priceRuleSchema, type PriceRuleValues } from "./schema"

function toValues(r?: PriceRule, productId?: string): PriceRuleValues {
  if (!r)
    return {
      name: "", type: "standard", productId: productId ?? "", tiers: [{ minQty: 1, unitPrice: undefined as unknown as number }],
      effectiveFrom: format(new Date(), "yyyy-MM-dd"), priority: 10, reason: "",
    }
  return {
    name: r.name, type: r.type, productId: r.product.id, variantId: r.variantId, buyerCategory: r.buyerCategory, customerId: r.customer?.id,
    contractId: r.contractId, tiers: r.tiers, minOrderQty: r.minOrderQty, maxOrderQty: r.maxOrderQty,
    effectiveFrom: r.effectiveFrom.slice(0, 10), effectiveTo: r.effectiveTo?.slice(0, 10), priority: r.priority, reason: "",
  }
}

/**
 * Create a rule, or revise one. Revising an active rule never mutates it in place:
 * the API closes the current version and creates a new one from `effectiveFrom`,
 * so prices already captured on orders remain untouched.
 */
export function PriceRuleDialog({ rule, trigger, defaultProductId }: { rule?: PriceRule; trigger: React.ReactNode; defaultProductId?: string }) {
  const [open, setOpen] = useState(false)
  const form = useZodForm(priceRuleSchema, toValues(rule, defaultProductId))
  const tiers = useFieldArray({ control: form.control, name: "tiers" })
  const type = form.watch("type")
  const close = () => { setOpen(false); form.reset(toValues(rule, defaultProductId)) }
  const create = priceRules.useCreate({ success: "Price rule created", invalidate: ["price-history"], onSuccess: close })
  const revise = priceRules.useAction<PriceRuleValues>("revise", { success: "Price change scheduled", invalidate: ["price-history"], onSuccess: close })
  const busy = create.isPending || revise.isPending
  const isRevision = !!rule && rule.status !== "scheduled"

  return (
    <Dialog open={open} onOpenChange={(o) => (o ? setOpen(true) : close())}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{rule ? (isRevision ? "Schedule price change" : "Edit scheduled rule") : "New price rule"}</DialogTitle>
          {isRevision && (
            <DialogDescription className="flex gap-2">
              <Info className="mt-0.5 size-4 shrink-0" /> The current rule stays in effect until the new effective date. Prices on existing orders are never changed.
            </DialogDescription>
          )}
        </DialogHeader>
        <Form {...form}>
          <form
            noValidate
            className="space-y-4"
            onSubmit={form.handleSubmit((v) => {
              const onError = (e: unknown) => applyServerErrors(e, form.setError as never)
              if (rule) revise.mutate({ id: rule.id, body: v }, { onError })
              else create.mutate(v, { onError })
            })}
          >
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <TextField control={form.control} name="name" label="Rule name" required placeholder="e.g. Hospital Q3 pricing" />
              <SelectField control={form.control} name="type" label="Rule type" required options={[...RULE_TYPES]} disabled={!!rule} />
              <PickerField control={form.control} name="productId" label="Product" required render={(v, on) => <ProductPicker value={v} valueLabel={rule?.product.name} onChange={on} disabled={!!rule} />} />
              {type === "buyer_category" && <SelectField control={form.control} name="buyerCategory" label="Buyer category" required options={BUYER_CATEGORIES} />}
              {(type === "negotiated" || type === "contract") && (
                <PickerField control={form.control} name="customerId" label="Customer" required render={(v, on) => <CustomerPicker value={v} valueLabel={rule?.customer?.name} onChange={on} />} />
              )}
            </div>

            <div className="space-y-2">
              <FormLabel>{type === "quantity_tier" ? "Quantity tiers" : "Unit price"} ({env.currency})</FormLabel>
              {tiers.fields.map((f, i) => (
                <div key={f.id} className="grid grid-cols-[1fr_1fr_1fr_auto] items-start gap-2">
                  <TextField control={form.control} name={`tiers.${i}.minQty`} type="number" placeholder="Min qty" />
                  <TextField control={form.control} name={`tiers.${i}.maxQty`} type="number" placeholder="Max qty (∞)" />
                  <TextField control={form.control} name={`tiers.${i}.unitPrice`} type="number" placeholder="Unit price" />
                  <Button type="button" variant="ghost" size="icon" disabled={tiers.fields.length === 1} onClick={() => tiers.remove(i)} aria-label="Remove tier"><Trash2 /></Button>
                </div>
              ))}
              <FormMessage>{form.formState.errors.tiers?.message ?? form.formState.errors.tiers?.root?.message}</FormMessage>
              {type === "quantity_tier" && (
                <Button type="button" variant="outline" size="sm" onClick={() => {
                  const last = form.getValues("tiers").at(-1)
                  tiers.append({ minQty: (last?.maxQty ?? last?.minQty ?? 0) + 1, unitPrice: undefined as unknown as number })
                }}><Plus /> Add tier</Button>
              )}
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <TextField control={form.control} name="effectiveFrom" label="Effective from" type="date" required />
              <TextField control={form.control} name="effectiveTo" label="Effective to" type="date" description="Leave empty for open-ended" />
              <TextField control={form.control} name="priority" label="Priority" type="number" description="Higher wins when rules overlap" />
              <TextField control={form.control} name="minOrderQty" label="Min order qty" type="number" />
              <TextField control={form.control} name="maxOrderQty" label="Max order qty" type="number" />
            </div>
            {rule && <TextareaField control={form.control} name="reason" label="Reason for change" rows={2} />}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={close}>Cancel</Button>
              <Button type="submit" disabled={busy}>{busy && <Loader2 className="animate-spin" />} {rule ? "Save" : "Create rule"}</Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  )
}
