"use client"

import type { Control, FieldValues, Path } from "react-hook-form"
import { TextField } from "@/components/form/fields"

/** Address sub-form; `prefix` is the object path, e.g. "address". */
export function AddressFields<T extends FieldValues>({ control, prefix, singleColumn }: { control: Control<T>; prefix: string; singleColumn?: boolean }) {
  const n = (k: string) => (prefix ? `${prefix}.${k}` : k) as Path<T>
  return (
    <div className={singleColumn ? "flex flex-col gap-4" : "grid grid-cols-1 gap-4 sm:grid-cols-2"}>
      <TextField control={control} name={n("line1")} label="Street address" required className="sm:col-span-2" autoComplete="address-line1" />
      <TextField control={control} name={n("line2")} label="Address line 2" className="sm:col-span-2" autoComplete="address-line2" />
      <TextField control={control} name={n("country")} label="Country" required autoComplete="country-name" />
      <TextField control={control} name={n("province")} label="Province / state" required autoComplete="address-level1" />
      <TextField control={control} name={n("district")} label="District" required />
      <TextField control={control} name={n("city")} label="City / municipality" required autoComplete="address-level2" />
      <TextField control={control} name={n("postalCode")} label="Postal code" autoComplete="postal-code" />
    </div>
  )
}

export const emptyAddress = { line1: "", line2: "", country: "Nepal", province: "", district: "", city: "", postalCode: "" }
