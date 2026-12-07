"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { format, addDays } from "date-fns"
import { Calculator, Loader2, Plus, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Form, FormItem, FormLabel, FormMessage } from "@/components/ui/form"
import { FormSection } from "@/components/form/form-section"
import { CheckboxGroupField, SelectField, TextField } from "@/components/form/fields"
import { CustomerPicker, PickerField, ProductPicker } from "@/components/shared/pickers"
import { applyServerErrors, useZodForm } from "@/hooks/use-zod-form"
import { env } from "@/lib/env"
import { money, num } from "@/lib/format"
import { BUYER_CATEGORIES } from "@/features/pricing/schema"
import type { Promotion } from "@/types/domain"
import { promotions, usePreviewDiscount } from "./api"
import { CAMPAIGNS, PROMO_TYPES, promotionSchema, type PromotionValues } from "./schema"

/** Chip list of picked entities. Labels are cached client-side as the user picks. */
function MultiPicker({ ids, labels, onAdd, onRemove, picker }: {
  ids: string[]
  labels: Record<string, string>
  onAdd: (id: string, label: string) => void
  onRemove: (id: string) => void
  picker: (onPick: (id: string, label: string) => void) => React.ReactNode
}) {
  return (
    <div className="space-y-2">
      {picker((id, label) => !ids.includes(id) && onAdd(id, label))}
      {ids.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {ids.map((id) => (
            <span key={id} className="inline-flex items-center gap-1 rounded-full bg-accent px-2.5 py-1 text-xs font-medium text-accent-foreground">
              {labels[id] ?? id}
              <button type="button" aria-label={`Remove ${labels[id] ?? id}`} onClick={() => onRemove(id)}><X className="size-3" /></button>
            </span>
          ))}
        </div>
      )}
    </div>
  )
}

function toValues(p?: Promotion): PromotionValues {
  if (!p) {
    const today = new Date()
    return { name: "", code: "", type: "percentage", campaign: "general", productIds: [], buyerCategories: [], customerIds: [], startsAt: format(today, "yyyy-MM-dd"), endsAt: format(addDays(today, 30), "yyyy-MM-dd") }
  }
  return {
    name: p.name, code: p.code ?? "", type: p.type, campaign: p.campaign, value: p.value, minQty: p.minQty, buyQty: p.buyQty, getQty: p.getQty,
    freeProductId: p.freeProductId, minOrderValue: p.minOrderValue, maxDiscount: p.maxDiscount, productIds: p.productIds,
    buyerCategories: p.buyerCategories ?? [], customerIds: p.customerIds ?? [], startsAt: p.startsAt.slice(0, 10), endsAt: p.endsAt.slice(0, 10), usageLimit: p.usageLimit,
  }
}

export function PromotionForm({ promotion }: { promotion?: Promotion }) {
  const router = useRouter()
  const form = useZodForm(promotionSchema, toValues(promotion))
  const [labels, setLabels] = useState<Record<string, string>>(() => Object.fromEntries((promotion?.products ?? []).map((p) => [p.id, p.name])))
  const [previewQty, setPreviewQty] = useState(10)
  const preview = usePreviewDiscount()
  const done = (p: Promotion) => router.push(`/promotions/${p.id}`)
  const create = promotions.useCreate({ success: (p) => (p.status === "pending_approval" ? "Promotion submitted for approval" : "Promotion created"), onSuccess: done })
  const update = promotions.useUpdate({ success: "Promotion updated", onSuccess: done })
  const type = form.watch("type")
  const campaign = form.watch("campaign")
  const productIds = form.watch("productIds")
  const customerIds = form.watch("customerIds")
  const cur = env.currency
  const busy = create.isPending || update.isPending

  async function runPreview() {
    const ok = await form.trigger()
    if (!ok) return
    const v = promotionSchema.parse(form.getValues())
    preview.mutate({ draft: v, lines: v.productIds.map((productId) => ({ productId, quantity: previewQty })) })
  }

  return (
    <Form {...form}>
      <form
        noValidate
        className="grid grid-cols-1 gap-6 xl:grid-cols-3"
        onSubmit={form.handleSubmit((v) => {
          const body = { ...v, code: v.code || undefined }
          const onError = (e: unknown) => applyServerErrors(e, form.setError as never)
          if (promotion) update.mutate({ id: promotion.id, body }, { onError })
          else create.mutate(body, { onError })
        })}
      >
        <div className="space-y-6 xl:col-span-2">
          <FormSection title="Scheme">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <TextField control={form.control} name="name" label="Promotion name" required className="sm:col-span-2" placeholder="e.g. Dashain bulk offer" />
              <SelectField control={form.control} name="type" label="Discount type" required options={[...PROMO_TYPES]} />
              <SelectField control={form.control} name="campaign" label="Campaign" required options={[...CAMPAIGNS]} />
              <TextField control={form.control} name="code" label="Promo code" description="Optional. Leave empty to apply automatically." />
              <TextField control={form.control} name="usageLimit" label="Usage limit" type="number" description="Total redemptions allowed" />
            </div>
          </FormSection>

          <FormSection title="Discount rules">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {(type === "percentage" || type === "quantity_discount" || type === "bulk_order") && <TextField control={form.control} name="value" label="Discount (%)" type="number" required />}
              {type === "fixed_amount" && <TextField control={form.control} name="value" label={`Amount off per unit (${cur})`} type="number" required />}
              {type === "quantity_discount" && <TextField control={form.control} name="minQty" label="Minimum quantity" type="number" required />}
              {type === "buy_x_get_y" && (
                <>
                  <TextField control={form.control} name="buyQty" label="Buy quantity (X)" type="number" required />
                  <TextField control={form.control} name="getQty" label="Free quantity (Y)" type="number" required />
                  <PickerField control={form.control} name="freeProductId" label="Free product" render={(v, on) => <ProductPicker value={v} onChange={on} />} />
                  <p className="self-end pb-2 text-xs text-muted-foreground">Leave free product empty to give the same product.</p>
                </>
              )}
              {type === "bulk_order" && <TextField control={form.control} name="minOrderValue" label={`Minimum order value (${cur})`} type="number" required />}
              {type !== "bulk_order" && <TextField control={form.control} name="minOrderValue" label={`Minimum order value (${cur})`} type="number" />}
              {(type === "percentage" || type === "quantity_discount" || type === "bulk_order") && <TextField control={form.control} name="maxDiscount" label={`Max discount per order (${cur})`} type="number" />}
            </div>
          </FormSection>

          <FormSection title="Eligibility">
            <div className="space-y-5">
              <FormItem>
                <FormLabel>Products<span className="text-destructive">*</span></FormLabel>
                <MultiPicker
                  ids={productIds}
                  labels={labels}
                  onAdd={(id, label) => { setLabels((l) => ({ ...l, [id]: label })); form.setValue("productIds", [...productIds, id], { shouldValidate: true }) }}
                  onRemove={(id) => form.setValue("productIds", productIds.filter((x) => x !== id), { shouldValidate: true })}
                  picker={(onPick) => <ProductPicker value={undefined} onChange={(id, p) => p && onPick(id, p.name)} />}
                />
                <FormMessage>{form.formState.errors.productIds?.message}</FormMessage>
              </FormItem>
              <CheckboxGroupField control={form.control} name="buyerCategories" label="Buyer categories" description="Leave all unchecked to allow every verified buyer." options={BUYER_CATEGORIES} />
              {(campaign === "customer_specific" || campaign === "contractual" || customerIds.length > 0) && (
                <FormItem>
                  <FormLabel>Customers{campaign === "customer_specific" && <span className="text-destructive">*</span>}</FormLabel>
                  <MultiPicker
                    ids={customerIds}
                    labels={labels}
                    onAdd={(id, label) => { setLabels((l) => ({ ...l, [id]: label })); form.setValue("customerIds", [...customerIds, id], { shouldValidate: true }) }}
                    onRemove={(id) => form.setValue("customerIds", customerIds.filter((x) => x !== id), { shouldValidate: true })}
                    picker={(onPick) => <CustomerPicker value={undefined} onChange={(id, c) => c && onPick(id, c.name)} />}
                  />
                  <FormMessage>{form.formState.errors.customerIds?.message}</FormMessage>
                </FormItem>
              )}
            </div>
          </FormSection>
        </div>

        <div className="space-y-6">
          <FormSection title="Schedule">
            <div className="grid grid-cols-1 gap-4">
              <TextField control={form.control} name="startsAt" label="Starts" type="date" required />
              <TextField control={form.control} name="endsAt" label="Ends" type="date" required />
            </div>
          </FormSection>

          <FormSection title="Preview" description="Calculated by the same engine used at checkout, including regulated price caps.">
            <div className="space-y-3">
              <div className="flex items-end gap-2">
                <div className="flex-1 space-y-1">
                  <label htmlFor="pq" className="text-sm font-medium">Qty per product</label>
                  <input id="pq" type="number" min={1} value={previewQty} onChange={(e) => setPreviewQty(Math.max(1, Number(e.target.value)))} className="h-9 w-full rounded-md border px-3 text-sm" />
                </div>
                <Button type="button" variant="outline" onClick={runPreview} disabled={preview.isPending}>{preview.isPending ? <Loader2 className="animate-spin" /> : <Calculator />} Preview</Button>
              </div>
              {preview.data && (
                <div className="space-y-2 rounded-lg border p-3 text-sm">
                  {preview.data.lines.map((l) => (
                    <div key={l.productId} className="flex justify-between gap-2">
                      <span className="truncate">{l.name} × {num(l.qty)}{l.freeQty > 0 && <span className="text-emerald-700"> +{num(l.freeQty)}</span>}</span>
                      <span className="tabular-nums text-emerald-700">−{money(l.discount)}</span>
                    </div>
                  ))}
                  <div className="flex justify-between border-t pt-2"><span>Subtotal</span><span className="tabular-nums">{money(preview.data.subtotal)}</span></div>
                  <div className="flex justify-between"><span>Discount</span><span className="tabular-nums text-emerald-700">−{money(preview.data.discount)}</span></div>
                  <div className="flex justify-between"><span>Tax</span><span className="tabular-nums">{money(preview.data.tax)}</span></div>
                  <div className="flex justify-between font-semibold"><span>Total</span><span className="tabular-nums">{money(preview.data.total)}</span></div>
                  {preview.data.warnings.map((w) => <p key={w} className="rounded bg-amber-50 px-2 py-1 text-xs text-amber-900">{w}</p>)}
                </div>
              )}
            </div>
          </FormSection>

          <div className="flex gap-2">
            <Button type="button" variant="outline" className="flex-1" onClick={() => router.back()}>Cancel</Button>
            <Button type="submit" className="flex-1" disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : <Plus />} {promotion ? "Save" : "Create"}</Button>
          </div>
        </div>
      </form>
    </Form>
  )
}
