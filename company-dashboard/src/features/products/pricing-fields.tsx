"use client"

import { useEffect, useState } from "react"
import { useWatch, type UseFormReturn } from "react-hook-form"
import { BadgePercent, Info } from "lucide-react"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { CheckboxField, SwitchField, TextField } from "@/components/form/fields"
import { env } from "@/lib/env"
import { money } from "@/lib/format"
import { cn } from "@/lib/utils"
import type { ProductFormValues } from "./schema"

const PRESETS = [5, 10, 15, 20, 25, 30]
const round2 = (n: number) => Math.round(n * 100) / 100
const pctOf = (mrp?: number, price?: number) => (mrp && price !== undefined && mrp > 0 && price <= mrp ? round2((1 - price / mrp) * 100) : undefined)

/**
 * MRP, discount and selling price, kept in sync:
 *  - type MRP + discount % → selling (wholesale) price is calculated,
 *  - or type the selling price → the discount % is calculated.
 * Only MRP and the selling price are saved; the backend prices every order from them (plus tiers/promotions).
 */
export function PricingFields({ form }: { form: UseFormReturn<ProductFormValues> }) {
  const cur = env.currency
  const [mrp, price, taxable, rate, inclusive] = useWatch({ control: form.control, name: ["mrp", "wholesalePrice", "tax.taxable", "tax.rate", "tax.inclusive"] })
  const [discount, setDiscount] = useState<string>(() => String(pctOf(mrp, price) ?? ""))

  // Keep the discount box in step when MRP or price change from elsewhere (typing the price, loading a product).
  useEffect(() => {
    const p = pctOf(mrp, price)
    setDiscount((d) => (p === undefined ? (mrp ? d : "") : Math.abs(Number(d) - p) < 0.01 ? d : String(p)))
  }, [mrp, price])

  function applyDiscount(raw: string) {
    setDiscount(raw)
    const d = Number(raw)
    if (!mrp || raw === "" || !Number.isFinite(d) || d < 0 || d >= 100) return
    form.setValue("wholesalePrice", round2(mrp * (1 - d / 100)), { shouldValidate: true, shouldDirty: true })
  }

  const pct = pctOf(mrp, price)
  const saving = mrp && price !== undefined && price <= mrp ? round2(mrp - price) : undefined
  const taxRate = taxable ? Number(rate) || 0 : 0
  const net = price === undefined ? undefined : inclusive ? round2(price / (1 + taxRate / 100)) : price
  const tax = net === undefined ? undefined : round2(net * (taxRate / 100))
  const gross = net === undefined || tax === undefined ? undefined : round2(net + tax)
  const overMrp = mrp !== undefined && price !== undefined && price > mrp

  return (
    <div className="grid grid-cols-1 gap-4">
      <TextField control={form.control} name="mrp" label={`MRP (${cur})`} type="number" description="Maximum retail price printed on the pack" />

      <div className="space-y-2">
        <Label htmlFor="discount-pct">Discount off MRP (%)</Label>
        <div className="relative">
          <Input id="discount-pct" type="number" inputMode="decimal" min={0} max={99} step="0.5" placeholder={mrp ? "e.g. 20" : "Enter MRP first"} disabled={!mrp} value={discount} onChange={(e) => applyDiscount(e.target.value)} className="pr-9" />
          <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">%</span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {PRESETS.map((d) => (
            <button key={d} type="button" disabled={!mrp} onClick={() => applyDiscount(String(d))}
              className={cn("rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors disabled:opacity-50", Number(discount) === d ? "border-primary bg-primary text-primary-foreground" : "border-border hover:border-highlight hover:text-highlight")}>
              {d}%
            </button>
          ))}
        </div>
      </div>

      <TextField control={form.control} name="wholesalePrice" label={`Selling price to buyers (${cur})`} type="number" required description="Wholesale price after discount. Typing it updates the discount %." />

      <SwitchField control={form.control} name="tax.taxable" label="Taxable" />
      {taxable && (
        <div className="grid grid-cols-2 gap-4">
          <TextField control={form.control} name="tax.rate" label="Tax rate (%)" type="number" />
          <TextField control={form.control} name="tax.hsCode" label="HS code" />
          <CheckboxField control={form.control} name="tax.inclusive" label="Prices include tax" className="col-span-2" />
        </div>
      )}

      {/* Live breakdown */}
      <div className="overflow-hidden rounded-xl border border-border/70">
        <div className="flex items-center justify-between gap-2 border-b border-border/70 bg-muted/40 px-3 py-2">
          <p className="text-sm font-semibold">Price per unit</p>
          {pct !== undefined && pct > 0 && <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-red-600 px-2 py-0.5 text-[11px] font-bold text-white"><BadgePercent className="size-3" /> {Math.round(pct)}% OFF</span>}
        </div>
        <dl className="space-y-1.5 px-3 py-2.5 text-sm tabular-nums">
          <div className="flex justify-between"><dt className="text-muted-foreground">MRP</dt><dd>{mrp ? money(mrp) : "—"}</dd></div>
          <div className="flex justify-between"><dt className="text-muted-foreground">Discount{pct !== undefined ? ` (${pct}%)` : ""}</dt><dd className="text-emerald-700 dark:text-emerald-400">{saving !== undefined ? `−${money(saving)}` : "—"}</dd></div>
          <div className="flex justify-between font-semibold"><dt>Selling price</dt><dd>{price !== undefined ? money(price) : "—"}</dd></div>
          {taxable && <div className="flex justify-between"><dt className="text-muted-foreground">Tax {taxRate}%{inclusive ? " (included)" : ""}</dt><dd>{tax !== undefined ? money(tax) : "—"}</dd></div>}
          <div className="flex justify-between border-t border-border/70 pt-1.5 font-semibold"><dt>Buyer pays incl. tax</dt><dd>{gross !== undefined ? money(gross) : "—"}</dd></div>
        </dl>
        {/* What the marketplace card will show */}
        {price !== undefined && (
          <div className="border-t border-border/70 bg-brand-50/60 px-3 py-2.5 dark:bg-accent/30">
            <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Buyers see</p>
            <div className="flex flex-wrap items-baseline gap-x-2">
              <span className="text-lg font-bold">{money(price)}</span>
              {mrp !== undefined && mrp > price && <span className="text-sm text-muted-foreground line-through">{money(mrp)}</span>}
              {pct !== undefined && pct > 0 && <span className="text-sm font-semibold text-emerald-700 dark:text-emerald-400">{Math.round(pct)}% off MRP</span>}
            </div>
          </div>
        )}
      </div>
      {overMrp && <p className="text-sm text-destructive">The selling price can&apos;t be higher than MRP.</p>}
      <p className="flex items-start gap-1.5 text-xs text-muted-foreground"><Info className="mt-0.5 size-3.5 shrink-0" /> Quantity tiers, buyer-category prices and time-limited offers can lower this price further. Manage them in Pricing and Promotions.</p>
    </div>
  )
}
