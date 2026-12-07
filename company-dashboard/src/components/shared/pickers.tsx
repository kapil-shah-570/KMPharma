"use client"

import type { Control, FieldValues, Path } from "react-hook-form"
import { FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form"
import { money } from "@/lib/format"
import type { Batch, Customer, Product, Warehouse } from "@/types/domain"
import { AsyncCombobox, type Option } from "./async-combobox"

type P = Pick<Product, "id" | "name" | "sku" | "wholesalePrice"> & Partial<Product>

export function ProductPicker(props: { value?: string; valueLabel?: string; onChange: (id: string, p?: P) => void; disabled?: boolean }) {
  return (
    <AsyncCombobox<P>
      endpoint="/company/products"
      aria-label="Product"
      placeholder="Search products…"
      extraParams={{ status: "active" }}
      toOption={(p) => ({ value: p.id, label: p.name, hint: `${p.sku} · ${money(p.wholesalePrice)}`, raw: p })}
      value={props.value}
      valueLabel={props.valueLabel}
      disabled={props.disabled}
      onChange={(v, o?: Option<P>) => props.onChange(v, o?.raw)}
    />
  )
}

export function CustomerPicker(props: { value?: string; valueLabel?: string; onChange: (id: string, c?: Customer) => void; disabled?: boolean }) {
  return (
    <AsyncCombobox<Customer>
      endpoint="/company/customers"
      aria-label="Customer"
      placeholder="Search verified buyers…"
      toOption={(c) => ({ value: c.id, label: c.name, hint: c.type, raw: c })}
      value={props.value}
      valueLabel={props.valueLabel}
      disabled={props.disabled}
      onChange={(v, o) => props.onChange(v, o?.raw)}
    />
  )
}

export function WarehousePicker(props: { value?: string; valueLabel?: string; onChange: (id: string, w?: Warehouse) => void; disabled?: boolean; exclude?: string }) {
  return (
    <AsyncCombobox<Warehouse>
      endpoint="/company/warehouses"
      aria-label="Warehouse"
      placeholder="Select warehouse…"
      extraParams={{ status: "active" }}
      toOption={(w) => ({ value: w.id, label: w.name, hint: w.code, raw: w })}
      value={props.value}
      valueLabel={props.valueLabel}
      disabled={props.disabled}
      onChange={(v, o) => props.onChange(v, o?.raw)}
    />
  )
}

/** Only sellable batches (status=available, not expired) unless includeAll. */
export function BatchPicker(props: { productId?: string; warehouseId?: string; value?: string; valueLabel?: string; onChange: (id: string, b?: Batch) => void; includeAll?: boolean; disabled?: boolean }) {
  const extra: Record<string, string> = {}
  if (props.productId) extra.productId = props.productId
  if (props.warehouseId) extra.warehouseId = props.warehouseId
  if (!props.includeAll) extra.status = "available"
  return (
    <AsyncCombobox<Batch>
      endpoint="/company/inventory/batches"
      aria-label="Batch"
      placeholder="Search batch number…"
      extraParams={{ ...extra, sort: "expiresAt" }}
      toOption={(b) => ({ value: b.id, label: `${b.batchNumber} · ${b.product.name}`, hint: `${b.available} avail · exp ${b.expiresAt.slice(0, 10)}`, raw: b })}
      value={props.value}
      valueLabel={props.valueLabel}
      disabled={props.disabled}
      onChange={(v, o) => props.onChange(v, o?.raw)}
    />
  )
}

/** RHF-bound wrapper for any picker that takes value/onChange. */
export function PickerField<T extends FieldValues>({
  control, name, label, required, render,
}: {
  control: Control<T>
  name: Path<T>
  label?: string
  required?: boolean
  render: (value: string | undefined, onChange: (v: string) => void) => React.ReactNode
}) {
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) => (
        <FormItem>
          {label && <FormLabel>{label}{required && <span className="text-destructive">*</span>}</FormLabel>}
          <FormControl>
            <div>{render(field.value, field.onChange)}</div>
          </FormControl>
          <FormMessage />
        </FormItem>
      )}
    />
  )
}
