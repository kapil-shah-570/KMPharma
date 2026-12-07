"use client"

import { useState } from "react"
import Link from "next/link"
import { z } from "zod"
import { Loader2, Lock } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Form, FormItem } from "@/components/ui/form"
import { FormSection } from "@/components/form/form-section"
import { TextField } from "@/components/form/fields"
import { FileUpload } from "@/components/common/file-upload"
import { QueryBoundary, FormSkeleton } from "@/components/common/states"
import { StatusBadge } from "@/components/common/status-badge"
import { AddressFields } from "@/components/shared/address-fields"
import { orgApi, useOrganization, useUpdateOrganization } from "@/features/organization/api"
import { useZodForm } from "@/hooks/use-zod-form"
import { useApiMutation } from "@/lib/api/resource"
import { addressSchema, emailSchema, optionalUrl, phoneSchema } from "@/lib/validators"
import { useAuthStore } from "@/stores/auth-store"
import type { FileRef, Organization } from "@/types/domain"

const schema = z.object({
  officialEmail: emailSchema,
  phone: phoneSchema,
  website: optionalUrl,
  contactPerson: z.object({ name: z.string().min(2), designation: z.string().min(2), email: emailSchema, phone: phoneSchema }),
  address: addressSchema,
})

function ProfileForm({ org }: { org: Organization }) {
  const form = useZodForm(schema, { officialEmail: org.officialEmail, phone: org.phone, website: org.website ?? "", contactPerson: org.contactPerson, address: { ...org.address, line2: org.address.line2 ?? "", postalCode: org.address.postalCode ?? "" } })
  const update = useUpdateOrganization()
  const [logo, setLogo] = useState<FileRef[]>(org.logo ? [org.logo] : [])
  const setOrganization = useAuthStore((s) => s.setOrganization)
  const saveLogo = useApiMutation((id: string) => orgApi.setLogo(id), { success: "Logo updated", invalidate: ["organization"], onSuccess: setOrganization })

  return (
    <>
      <FormSection title="Legal identity" description="Regulated fields. Changes require compliance re-verification.">
        <dl className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-2">
          {[["Legal name", org.legalName], ["Registration no.", org.registrationNumber], ["PAN / VAT", org.panVatNumber], ["Business type", org.type.replace(/_/g, " ")]].map(([l, v]) => (
            <div key={l}><dt className="flex items-center gap-1 text-muted-foreground"><Lock className="size-3" /> {l}</dt><dd className="font-medium capitalize">{v}</dd></div>
          ))}
          <div><dt className="text-muted-foreground">Verification</dt><dd><StatusBadge status={org.status} /></dd></div>
        </dl>
        <p className="mt-4 text-sm text-muted-foreground">To change these, <Link href="/support" className="text-primary hover:underline">open a compliance ticket</Link>.</p>
      </FormSection>
      <FormSection title="Logo">
        <FormItem>
          <FileUpload purpose="logo" multiple={false} accept="image/png,image/jpeg,image/webp" maxSizeMb={2} value={logo} onChange={(f) => { setLogo(f); if (f[0]) saveLogo.mutate(f[0].id) }} />
        </FormItem>
      </FormSection>
      <Form {...form}>
        <form noValidate className="space-y-6" onSubmit={form.handleSubmit((v) => update.mutate({ ...v, website: v.website || undefined }))}>
          <FormSection title="Contact details">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <TextField control={form.control} name="officialEmail" label="Official email" type="email" required />
              <TextField control={form.control} name="phone" label="Office phone" required />
              <TextField control={form.control} name="website" label="Website" />
            </div>
          </FormSection>
          <FormSection title="Authorized contact person">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <TextField control={form.control} name="contactPerson.name" label="Name" required />
              <TextField control={form.control} name="contactPerson.designation" label="Designation" required />
              <TextField control={form.control} name="contactPerson.email" label="Email" type="email" required />
              <TextField control={form.control} name="contactPerson.phone" label="Phone" required />
            </div>
          </FormSection>
          <FormSection title="Registered address"><AddressFields control={form.control} prefix="address" /></FormSection>
          <div className="flex justify-end"><Button type="submit" disabled={update.isPending || !form.formState.isDirty}>{update.isPending && <Loader2 className="animate-spin" />} Save changes</Button></div>
        </form>
      </Form>
    </>
  )
}

export default function ProfileSettingsPage() {
  const q = useOrganization()
  return <QueryBoundary skeleton={<FormSkeleton />} query={q}>{(org) => <ProfileForm org={org} />}</QueryBoundary>
}
