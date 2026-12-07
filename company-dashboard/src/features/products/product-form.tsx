"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { useFieldArray } from "react-hook-form"
import { Loader2, Plus, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Form, FormLabel } from "@/components/ui/form"
import { Separator } from "@/components/ui/separator"
import { FormSection } from "@/components/form/form-section"
import { CheckboxField, SelectField, TextField, TextareaField } from "@/components/form/fields"
import { applyServerErrors, useZodForm } from "@/hooks/use-zod-form"
import { env } from "@/lib/env"
import type { FileRef, Product } from "@/types/domain"
import { products, useCategories } from "./api"
import { PricingFields } from "./pricing-fields"
import { ProductImagesField } from "./product-images"
import { AVAILABILITY, DOSAGE_FORMS, PRESCRIPTION_CLASSES, STORAGE_CONDITIONS, UNITS, emptyProduct, productSchema, type ProductFormValues } from "./schema"

const toOpts = (xs: readonly string[]) => xs.map((x) => ({ value: x, label: x[0].toUpperCase() + x.slice(1) }))

export function productToForm(p: Product): ProductFormValues {
  return {
    name: p.name, brandName: p.brandName, genericName: p.genericName, manufacturer: p.manufacturer, description: p.description ?? "",
    categoryId: p.category.id, activeIngredients: p.activeIngredients.length ? p.activeIngredients : [{ name: "", strength: "" }],
    strength: p.strength, dosageForm: p.dosageForm, packageSize: p.packageSize, unit: p.unit, sku: p.sku, gtin: p.gtin ?? "",
    imageIds: p.images.map((i) => i.id), registrationNumber: p.registrationNumber ?? "", regulatoryClass: p.regulatoryClass ?? "",
    storage: { ...p.storage, notes: p.storage.notes ?? "" }, prescriptionClass: p.prescriptionClass, mrp: p.mrp, wholesalePrice: p.wholesalePrice,
    tax: { ...p.tax, hsCode: p.tax.hsCode ?? "" }, minOrderQty: p.minOrderQty, maxOrderQty: p.maxOrderQty, availability: p.availability,
    variants: p.variants.map((v) => ({ ...v, gtin: v.gtin ?? "", strength: v.strength ?? "" })), submitForApproval: false,
  }
}

export function ProductForm({ product, duplicateOf }: { product?: Product; duplicateOf?: Product }) {
  const router = useRouter()
  const source = product ?? duplicateOf
  const initial: ProductFormValues = source
    ? { ...productToForm(source), ...(duplicateOf ? { sku: `${duplicateOf.sku}-COPY`, gtin: "", name: `${duplicateOf.name} (copy)`, variants: [], submitForApproval: false } : {}) }
    : emptyProduct
  const [images, setImages] = useState<FileRef[]>(source?.images ?? [])
  const form = useZodForm(productSchema, initial)
  const ingredients = useFieldArray({ control: form.control, name: "activeIngredients" })
  const variants = useFieldArray({ control: form.control, name: "variants" })
  const categories = useCategories()

  const onDone = (p: Product) => router.push(`/products/${p.id}`)
  const create = products.useCreate({ success: (p) => (p.status === "pending_approval" ? "Product submitted for approval" : "Product saved"), onSuccess: onDone })
  const update = products.useUpdate({ success: (p) => (p.status === "pending_approval" ? "Changes submitted for approval" : "Product updated"), onSuccess: onDone })
  const busy = create.isPending || update.isPending
  const cur = env.currency

  const submit = form.handleSubmit((values) => {
    const body = { ...values, imageIds: images.map((i) => i.id), gtin: values.gtin || undefined }
    const opts = { onError: (e: unknown) => applyServerErrors(e, form.setError as never) }
    if (product) update.mutate({ id: product.id, body }, opts)
    else create.mutate(body, opts)
  })

  return (
    <Form {...form}>
      <form onSubmit={submit} className="grid grid-cols-1 gap-6 xl:grid-cols-3" noValidate>
        <div className="space-y-6 xl:col-span-2">
          <FormSection title="Basic information">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <TextField control={form.control} name="name" label="Product name" required className="sm:col-span-2" />
              <TextField control={form.control} name="brandName" label="Brand name" required />
              <TextField control={form.control} name="genericName" label="Generic name" required />
              <TextField control={form.control} name="manufacturer" label="Manufacturer" required />
              <SelectField control={form.control} name="categoryId" label="Category" required options={(categories.data ?? []).map((c) => ({ value: c.id, label: c.name }))} placeholder={categories.isLoading ? "Loading…" : "Select category"} />
              <TextareaField control={form.control} name="description" label="Description" rows={4} className="sm:col-span-2" />
            </div>
          </FormSection>

          <FormSection title="Composition & form">
            <div className="space-y-3">
              <FormLabel>Active ingredients<span className="text-destructive">*</span></FormLabel>
              {ingredients.fields.map((f, i) => (
                <div key={f.id} className="flex items-start gap-2">
                  <TextField control={form.control} name={`activeIngredients.${i}.name`} className="flex-1" placeholder="Ingredient (e.g. Paracetamol)" />
                  <TextField control={form.control} name={`activeIngredients.${i}.strength`} className="w-36" placeholder="500 mg" />
                  <Button type="button" variant="ghost" size="icon" disabled={ingredients.fields.length === 1} onClick={() => ingredients.remove(i)} aria-label="Remove ingredient"><Trash2 /></Button>
                </div>
              ))}
              <Button type="button" variant="outline" size="sm" onClick={() => ingredients.append({ name: "", strength: "" })}><Plus /> Add ingredient</Button>
            </div>
            <Separator className="my-4" />
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <TextField control={form.control} name="strength" label="Strength" required placeholder="500 mg" />
              <SelectField control={form.control} name="dosageForm" label="Dosage form" required options={toOpts(DOSAGE_FORMS)} />
              <TextField control={form.control} name="packageSize" label="Package size" required placeholder="10 x 10 tablets" />
              <SelectField control={form.control} name="unit" label="Unit of sale" required options={toOpts(UNITS)} />
            </div>
          </FormSection>

          <FormSection title="Identification & regulatory">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <TextField control={form.control} name="sku" label="SKU" required />
              <TextField control={form.control} name="gtin" label="Barcode / GTIN" />
              <TextField control={form.control} name="registrationNumber" label="Product registration number" description="DDA or national regulator registration" />
              <TextField control={form.control} name="regulatoryClass" label="Regulatory classification" placeholder="e.g. Schedule G" />
              <SelectField control={form.control} name="prescriptionClass" label="Prescription classification" required options={PRESCRIPTION_CLASSES} />
            </div>
          </FormSection>

          <FormSection title="Storage requirements">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <SelectField control={form.control} name="storage.condition" label="Storage condition" required options={STORAGE_CONDITIONS} />
              <TextField control={form.control} name="storage.minTempC" label="Min temp (°C)" type="number" />
              <TextField control={form.control} name="storage.maxTempC" label="Max temp (°C)" type="number" />
              <TextareaField control={form.control} name="storage.notes" label="Handling notes" className="sm:col-span-3" rows={2} placeholder="Protect from light, do not freeze…" />
            </div>
          </FormSection>

          <FormSection title="Variants" description="Different pack sizes or strengths sold under this product. Each variant has its own SKU and price.">
            <div className="space-y-4">
              {variants.fields.length === 0 && <p className="text-sm text-muted-foreground">No variants. The product is sold as a single SKU.</p>}
              {variants.fields.map((f, i) => (
                <div key={f.id} className="rounded-lg border p-3">
                  <div className="mb-3 flex items-center justify-between">
                    <p className="text-sm font-medium">Variant {i + 1}</p>
                    <Button type="button" variant="ghost" size="sm" onClick={() => variants.remove(i)}><Trash2 /> Remove</Button>
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <TextField control={form.control} name={`variants.${i}.name`} label="Name" required placeholder="Strip of 10" />
                    <TextField control={form.control} name={`variants.${i}.sku`} label="SKU" required />
                    <TextField control={form.control} name={`variants.${i}.gtin`} label="GTIN" />
                    <TextField control={form.control} name={`variants.${i}.packageSize`} label="Package size" required />
                    <TextField control={form.control} name={`variants.${i}.strength`} label="Strength" />
                    <TextField control={form.control} name={`variants.${i}.mrp`} label={`MRP (${cur})`} type="number" />
                    <TextField control={form.control} name={`variants.${i}.wholesalePrice`} label={`Wholesale (${cur})`} type="number" required />
                    <SelectField control={form.control} name={`variants.${i}.status`} label="Status" options={[{ value: "active", label: "Active" }, { value: "inactive", label: "Inactive" }]} />
                    <TextField control={form.control} name={`variants.${i}.minOrderQty`} label="Min order qty" type="number" required />
                    <TextField control={form.control} name={`variants.${i}.maxOrderQty`} label="Max order qty" type="number" />
                  </div>
                </div>
              ))}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => variants.append({ name: "", sku: "", gtin: "", packageSize: "", strength: "", wholesalePrice: undefined as unknown as number, minOrderQty: 1, status: "active" })}
              >
                <Plus /> Add variant
              </Button>
            </div>
          </FormSection>
        </div>

        <div className="space-y-6">
          <FormSection title="Product images" description="Shown on the marketplace. The first image is the cover.">
            <ProductImagesField value={images} onChange={setImages} />
          </FormSection>

          <FormSection title="Price & discount" description="Set MRP and a discount, or type the selling price directly.">
            <PricingFields form={form} />
          </FormSection>

          <FormSection title="Ordering & availability">
            <div className="grid grid-cols-1 gap-4">
              <div className="grid grid-cols-2 gap-4">
                <TextField control={form.control} name="minOrderQty" label="Min order qty" type="number" required />
                <TextField control={form.control} name="maxOrderQty" label="Max order qty" type="number" />
              </div>
              <SelectField control={form.control} name="availability" label="Availability" options={AVAILABILITY} />
            </div>
          </FormSection>

          <div className="sticky bottom-4 space-y-3 rounded-xl border bg-card p-4 shadow-sm">
            <CheckboxField control={form.control} name="submitForApproval" label="Submit for marketplace approval" description="Products go live only after compliance approval. Leave unchecked to save as draft." />
            <div className="flex gap-2">
              <Button type="button" variant="outline" className="flex-1" onClick={() => router.back()}>Cancel</Button>
              <Button type="submit" className="flex-1" disabled={busy}>{busy && <Loader2 className="animate-spin" />} {product ? "Save changes" : "Save product"}</Button>
            </div>
          </div>
        </div>
      </form>
    </Form>
  )
}
