"use client"

import { Suspense, useEffect, useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { useFieldArray } from "react-hook-form"
import { z } from "zod"
import { addDays, format } from "date-fns"
import { Loader2, Plus, Send, Trash2, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Form, FormItem, FormLabel, FormMessage } from "@/components/ui/form"
import { PageHeader } from "@/components/common/page-header"
import { FileUpload } from "@/components/common/file-upload"
import { FormSection } from "@/components/form/form-section"
import { SelectField, SwitchField, TextField, TextareaField } from "@/components/form/fields"
import { AsyncCombobox } from "@/components/shared/async-combobox"
import { branches } from "@/features/organization/api"
import { rfqs } from "@/features/rfqs/api"
import { useZodForm } from "@/hooks/use-zod-form"
import { api } from "@/lib/api/client"
import type { FileRef, MarketplaceProduct, Supplier } from "@/types/domain"

const today = () => format(new Date(), "yyyy-MM-dd")
const schema = z
  .object({
    title: z.string().min(3, "Required"),
    branchId: z.string().min(1, "Select branch"),
    items: z.array(z.object({ productId: z.string().optional(), productName: z.string().min(2, "Required"), genericName: z.string().optional(), strength: z.string().optional(), dosageForm: z.string().optional(), quantity: z.number({ error: "Required" }).int().min(1), unit: z.string().min(1, "Required"), notes: z.string().optional() })).min(1),
    deliveryLocation: z.string().min(3, "Required"),
    requiredBy: z.string().optional(),
    expiresAt: z.string().min(1, "Required").refine((v) => v > today(), "Must be in the future"),
    deliveryRequirements: z.string().optional(),
    paymentTermsPreferred: z.string().optional(),
    openToAllVerified: z.boolean(),
    supplierIds: z.array(z.string()),
  })
  .refine((v) => v.openToAllVerified || v.supplierIds.length > 0, { path: ["supplierIds"], message: "Invite at least one supplier or open to all verified suppliers" })
  .refine((v) => !v.requiredBy || v.requiredBy >= v.expiresAt, { path: ["requiredBy"], message: "Must be on or after the quotation deadline" })

function NewRfq() {
  const sp = useSearchParams()
  const router = useRouter()
  const br = branches.useList({ status: "active", limit: 100 })
  const [files, setFiles] = useState<FileRef[]>([])
  const [supplierLabels, setSupplierLabels] = useState<Record<string, string>>({})
  const form = useZodForm(schema, {
    title: "", branchId: "", items: [{ productName: "", quantity: Number(sp.get("qty")) || 100, unit: "units" }], deliveryLocation: "",
    expiresAt: format(addDays(new Date(), 7), "yyyy-MM-dd"), openToAllVerified: true, supplierIds: [],
  })
  const items = useFieldArray({ control: form.control, name: "items" })
  const supplierIds = form.watch("supplierIds")
  const open = form.watch("openToAllVerified")
  const create = rfqs.useCreate({ success: (r) => (r.status === "draft" ? "Draft saved" : "RFQ sent to suppliers"), onSuccess: (r) => router.push(`/account/rfqs/${r.id}`) })

  // Prefill from a product page link
  useEffect(() => {
    const pid = sp.get("productId")
    if (!pid) return
    api.get<MarketplaceProduct>(`/marketplace/products/by-id/${pid}`).then((p) => {
      form.setValue("items.0", { productId: p.id, productName: p.name, genericName: p.genericName, strength: p.strength, dosageForm: p.dosageForm, quantity: Number(sp.get("qty")) || p.minOrderQty, unit: p.unit })
      form.setValue("title", `Bulk quotation: ${p.genericName} ${p.strength}`)
    }).catch(() => undefined)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const b = br.data?.items.find((x) => x.id === form.getValues("branchId"))
    if (b && !form.getValues("deliveryLocation")) form.setValue("deliveryLocation", [b.address.line1, b.address.city, b.address.district].join(", "))
  })

  const submit = (publish: boolean) => form.handleSubmit((v) => create.mutate({ ...v, publish, supplierIds: v.openToAllVerified ? [] : v.supplierIds, attachmentIds: files.map((f) => f.id) }))()

  return (
    <Form {...form}>
      <form noValidate onSubmit={(e) => { e.preventDefault(); submit(true) }} className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">
          <FormSection title="Request">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <TextField control={form.control} name="title" label="Title" required className="sm:col-span-2" placeholder="e.g. Q1 antibiotics tender" />
              <SelectField control={form.control} name="branchId" label="Branch" required options={(br.data?.items ?? []).map((b) => ({ value: b.id, label: b.name }))} />
              <TextField control={form.control} name="deliveryLocation" label="Delivery location" required />
            </div>
          </FormSection>
          <FormSection title="Products" description="Pick from the catalogue or describe the product by generic name and strength.">
            <div className="space-y-3">
              {items.fields.map((f, i) => (
                <div key={f.id} className="space-y-3 rounded-lg border p-3">
                  <div className="flex items-center justify-between"><p className="text-sm font-medium">Item {i + 1}</p><Button type="button" variant="ghost" size="sm" disabled={items.fields.length === 1} onClick={() => items.remove(i)}><Trash2 /> Remove</Button></div>
                  <AsyncCombobox<MarketplaceProduct>
                    endpoint="/marketplace/products"
                    placeholder="Search catalogue (optional)…"
                    aria-label="Catalogue product"
                    value={form.watch(`items.${i}.productId`)}
                    valueLabel={form.watch(`items.${i}.productName`)}
                    toOption={(p) => ({ value: p.id, label: p.name, hint: `${p.genericName} · ${p.strength}`, raw: p })}
                    onChange={(id, o) => o?.raw && form.setValue(`items.${i}`, { ...form.getValues(`items.${i}`), productId: id, productName: o.raw.name, genericName: o.raw.genericName, strength: o.raw.strength, dosageForm: o.raw.dosageForm, unit: o.raw.unit })}
                  />
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <TextField control={form.control} name={`items.${i}.productName`} label="Product / description" required className="sm:col-span-3" />
                    <TextField control={form.control} name={`items.${i}.genericName`} label="Generic" />
                    <TextField control={form.control} name={`items.${i}.strength`} label="Strength" />
                    <TextField control={form.control} name={`items.${i}.dosageForm`} label="Dosage form" />
                    <TextField control={form.control} name={`items.${i}.quantity`} label="Quantity" type="number" required />
                    <TextField control={form.control} name={`items.${i}.unit`} label="Unit" required />
                    <TextField control={form.control} name={`items.${i}.notes`} label="Notes" />
                  </div>
                </div>
              ))}
              <Button type="button" variant="outline" size="sm" onClick={() => items.append({ productName: "", quantity: 100, unit: "units" })}><Plus /> Add item</Button>
            </div>
          </FormSection>
          <FormSection title="Requirements">
            <div className="grid grid-cols-1 gap-4">
              <TextareaField control={form.control} name="deliveryRequirements" label="Delivery requirements" rows={3} placeholder="Cold chain, min. 18 months shelf life, split deliveries…" />
              <TextField control={form.control} name="paymentTermsPreferred" label="Preferred payment terms" placeholder="e.g. 30 days credit" />
              <FormItem><FormLabel>Attachments</FormLabel><FileUpload purpose="attachment" value={files} onChange={setFiles} label="Specifications, tender documents…" /></FormItem>
            </div>
          </FormSection>
        </div>
        <div className="space-y-6">
          <FormSection title="Timeline">
            <div className="grid gap-4">
              <TextField control={form.control} name="expiresAt" label="Quotation deadline" type="date" required />
              <TextField control={form.control} name="requiredBy" label="Delivery required by" type="date" />
            </div>
          </FormSection>
          <FormSection title="Suppliers">
            <div className="space-y-4">
              <SwitchField control={form.control} name="openToAllVerified" label="Open to all verified suppliers" description="Any eligible supplier can quote." />
              {!open && (
                <FormItem>
                  <FormLabel>Invite suppliers</FormLabel>
                  <AsyncCombobox<Supplier> endpoint="/marketplace/suppliers" placeholder="Search suppliers…" aria-label="Invite supplier" value={undefined} toOption={(s) => ({ value: s.id, label: s.name, hint: s.location.city })} onChange={(id, o) => { if (!supplierIds.includes(id)) { setSupplierLabels((l) => ({ ...l, [id]: o?.label ?? id })); form.setValue("supplierIds", [...supplierIds, id], { shouldValidate: true }) } }} />
                  <div className="flex flex-wrap gap-1.5">{supplierIds.map((id) => <span key={id} className="inline-flex items-center gap-1 rounded-full bg-accent px-2.5 py-1 text-xs">{supplierLabels[id]}<button type="button" aria-label="Remove" onClick={() => form.setValue("supplierIds", supplierIds.filter((x) => x !== id))}><X className="size-3" /></button></span>)}</div>
                  <FormMessage>{form.formState.errors.supplierIds?.message}</FormMessage>
                </FormItem>
              )}
            </div>
          </FormSection>
          <div className="flex gap-2">
            <Button type="button" variant="outline" className="flex-1" disabled={create.isPending} onClick={() => submit(false)}>Save draft</Button>
            <Button type="submit" className="flex-1" disabled={create.isPending}>{create.isPending ? <Loader2 className="animate-spin" /> : <Send />} Send RFQ</Button>
          </div>
        </div>
      </form>
    </Form>
  )
}

export default function NewRfqPage() {
  return <><PageHeader title="New request for quotation" /><Suspense><NewRfq /></Suspense></>
}
