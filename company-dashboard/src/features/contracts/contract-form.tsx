"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { useFieldArray } from "react-hook-form"
import { addYears, format } from "date-fns"
import { Loader2, Plus, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Form, FormItem, FormMessage } from "@/components/ui/form"
import { FormSection } from "@/components/form/form-section"
import { SelectField, SwitchField, TextField } from "@/components/form/fields"
import { FileUpload } from "@/components/common/file-upload"
import { CustomerPicker, PickerField, ProductPicker } from "@/components/shared/pickers"
import { applyServerErrors, useZodForm } from "@/hooks/use-zod-form"
import { env } from "@/lib/env"
import type { Contract, FileRef } from "@/types/domain"
import { contracts } from "./api"
import { contractSchema, type ContractValues } from "./schema"

function toValues(c?: Contract): ContractValues {
  const today = new Date()
  if (!c)
    return {
      title: "", customerId: "", items: [{ productId: "", unitPrice: undefined as unknown as number }], commitmentType: "none",
      startsAt: format(today, "yyyy-MM-dd"), endsAt: format(addYears(today, 1), "yyyy-MM-dd"), autoRenew: false, renewalReminderDays: 30, paymentTerms: "", attachmentIds: [],
    }
  return {
    title: c.title, customerId: c.customer.id, items: c.items.map((i) => ({ productId: i.productId, productName: i.productName, unitPrice: i.unitPrice, minQty: i.minQty })),
    commitmentType: c.minimumCommitment?.type ?? "none", commitmentAmount: c.minimumCommitment?.amount, startsAt: c.startsAt.slice(0, 10), endsAt: c.endsAt.slice(0, 10),
    autoRenew: c.autoRenew, renewalReminderDays: c.renewalReminderDays, paymentTerms: c.paymentTerms ?? "", attachmentIds: c.attachments.map((a) => a.id),
  }
}

export function ContractForm({ contract }: { contract?: Contract }) {
  const router = useRouter()
  const form = useZodForm(contractSchema, toValues(contract))
  const items = useFieldArray({ control: form.control, name: "items" })
  const [files, setFiles] = useState<FileRef[]>(contract?.attachments ?? [])
  const commitment = form.watch("commitmentType")
  const done = (c: Contract) => router.push(`/contracts/${c.id}`)
  const create = contracts.useCreate({ success: "Contract saved as draft", onSuccess: done })
  const update = contracts.useUpdate({ success: "Contract updated", onSuccess: done })
  const busy = create.isPending || update.isPending

  return (
    <Form {...form}>
      <form
        noValidate
        className="grid grid-cols-1 gap-6 xl:grid-cols-3"
        onSubmit={form.handleSubmit((v) => {
          const body = { ...v, attachmentIds: files.map((f) => f.id) }
          const onError = (e: unknown) => applyServerErrors(e, form.setError as never)
          if (contract) update.mutate({ id: contract.id, body }, { onError })
          else create.mutate(body, { onError })
        })}
      >
        <div className="space-y-6 xl:col-span-2">
          <FormSection title="Agreement">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <TextField control={form.control} name="title" label="Contract title" required className="sm:col-span-2" placeholder="e.g. Annual supply agreement 2026" />
              <PickerField control={form.control} name="customerId" label="Buyer" required render={(v, on) => <CustomerPicker value={v} valueLabel={contract?.customer.name} onChange={on} disabled={!!contract && contract.status !== "draft"} />} />
              <TextField control={form.control} name="paymentTerms" label="Payment terms" placeholder="e.g. 45 days credit" />
            </div>
          </FormSection>
          <FormSection title="Products & contract pricing" description="Contract prices override standard pricing for this buyer while the contract is active.">
            <div className="space-y-2">
              {items.fields.map((f, i) => (
                <div key={f.id} className="grid grid-cols-1 items-start gap-2 sm:grid-cols-[1fr_150px_120px_auto]">
                  <PickerField control={form.control} name={`items.${i}.productId`} render={(v, on) => <ProductPicker value={v} valueLabel={form.getValues(`items.${i}.productName`)} onChange={(id, p) => { on(id); if (p) { form.setValue(`items.${i}.productName`, p.name); if (!form.getValues(`items.${i}.unitPrice`)) form.setValue(`items.${i}.unitPrice`, p.wholesalePrice) } }} />} />
                  <TextField control={form.control} name={`items.${i}.unitPrice`} type="number" placeholder={`Price (${env.currency})`} />
                  <TextField control={form.control} name={`items.${i}.minQty`} type="number" placeholder="Min qty" />
                  <Button type="button" variant="ghost" size="icon" disabled={items.fields.length === 1} onClick={() => items.remove(i)} aria-label="Remove product"><Trash2 /></Button>
                </div>
              ))}
              <FormMessage>{form.formState.errors.items?.message ?? form.formState.errors.items?.root?.message}</FormMessage>
              <Button type="button" variant="outline" size="sm" onClick={() => items.append({ productId: "", unitPrice: undefined as unknown as number })}><Plus /> Add product</Button>
            </div>
          </FormSection>
          <FormSection title="Documents">
            <FormItem><FileUpload purpose="contract" accept=".pdf,.doc,.docx,.jpg,.png" value={files} onChange={setFiles} label="Upload signed agreement and annexures" /></FormItem>
          </FormSection>
        </div>
        <div className="space-y-6">
          <FormSection title="Term & renewal">
            <div className="grid grid-cols-1 gap-4">
              <TextField control={form.control} name="startsAt" label="Start date" type="date" required />
              <TextField control={form.control} name="endsAt" label="End date" type="date" required />
              <SwitchField control={form.control} name="autoRenew" label="Auto-renew" description="Renews for the same term unless terminated" />
              <TextField control={form.control} name="renewalReminderDays" label="Renewal reminder (days before end)" type="number" />
            </div>
          </FormSection>
          <FormSection title="Minimum purchase commitment">
            <div className="grid grid-cols-1 gap-4">
              <SelectField control={form.control} name="commitmentType" label="Commitment" options={[{ value: "none", label: "None" }, { value: "value", label: "Minimum order value" }, { value: "quantity", label: "Minimum total quantity" }]} />
              {commitment !== "none" && <TextField control={form.control} name="commitmentAmount" label={commitment === "value" ? `Amount (${env.currency})` : "Units"} type="number" required />}
            </div>
          </FormSection>
          <div className="flex gap-2">
            <Button type="button" variant="outline" className="flex-1" onClick={() => router.back()}>Cancel</Button>
            <Button type="submit" className="flex-1" disabled={busy}>{busy && <Loader2 className="animate-spin" />} Save</Button>
          </div>
        </div>
      </form>
    </Form>
  )
}
