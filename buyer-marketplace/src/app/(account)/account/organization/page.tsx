"use client"

import Link from "next/link"
import { z } from "zod"
import { Check, Loader2, Lock, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Form } from "@/components/ui/form"
import { PageHeader } from "@/components/common/page-header"
import { FormSection } from "@/components/form/form-section"
import { TextField } from "@/components/form/fields"
import { QueryBoundary, FormSkeleton } from "@/components/common/states"
import { StatusBadge } from "@/components/common/status-badge"
import { Can } from "@/components/common/can"
import { AddressFields } from "@/components/shared/address-fields"
import { LicenseManager } from "@/components/shared/license-manager"
import { useOrganization, useUpdateOrganization } from "@/features/organization/api"
import { useZodForm } from "@/hooks/use-zod-form"
import { BUYER_TYPE_LABELS, PERMISSIONS } from "@/lib/permissions"
import { addressSchema, emailSchema, optionalUrl, phoneSchema } from "@/lib/validators"
import type { BuyerOrganization } from "@/types/domain"

const schema = z.object({
  email: emailSchema, phone: phoneSchema, website: optionalUrl,
  contactPerson: z.object({ name: z.string().min(2), designation: z.string().min(2), email: emailSchema, phone: phoneSchema }),
  address: addressSchema,
})

function Eligibility({ org }: { org: BuyerOrganization }) {
  const e = org.eligibility
  const rows = [["OTC products", e.otc], ["Prescription (Rx) products", e.prescription], ["Controlled substances", e.controlled], ["Narcotic & psychotropic", e.narcotic], ["Wholesale for resale", e.wholesaleResale]] as const
  return (
    <FormSection title="Purchase eligibility" description="Determined by your organization type and verified licenses. Upload additional licenses to expand eligibility.">
      <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">{rows.map(([l, ok]) => <li key={l} className="flex items-center gap-2 text-sm">{ok ? <Check className="size-4 text-emerald-600" /> : <X className="size-4 text-muted-foreground" />} <span className={ok ? "" : "text-muted-foreground"}>{l}</span></li>)}</ul>
    </FormSection>
  )
}

function Profile({ org }: { org: BuyerOrganization }) {
  const form = useZodForm(schema, { email: org.email, phone: org.phone, website: org.website ?? "", contactPerson: org.contactPerson, address: { ...org.address, line2: org.address.line2 ?? "", postalCode: org.address.postalCode ?? "" } })
  const update = useUpdateOrganization()
  return (
    <>
      <FormSection title="Legal identity" description="Regulated fields — changes require re-verification.">
        <dl className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-2">
          {[["Legal name", org.legalName], ["Organization type", BUYER_TYPE_LABELS[org.type]], ["Registration no.", org.registrationNumber], ["PAN / VAT", org.panVatNumber]].map(([l, v]) => <div key={l}><dt className="flex items-center gap-1 text-muted-foreground"><Lock className="size-3" /> {l}</dt><dd className="font-medium">{v}</dd></div>)}
          <div><dt className="text-muted-foreground">Verification</dt><dd><StatusBadge status={org.status} /></dd></div>
        </dl>
        <p className="mt-3 text-sm text-muted-foreground">To change these, <Link href="/account/support" className="text-primary hover:underline">open a compliance ticket</Link>.</p>
      </FormSection>
      <Eligibility org={org} />
      <FormSection title="Business licenses & documents"><Can permission={PERMISSIONS.orgManage} fallback={<p className="text-sm text-muted-foreground">Only organization admins can manage licenses.</p>}><LicenseManager /></Can></FormSection>
      <Can permission={PERMISSIONS.orgManage}>
        <Form {...form}>
          <form noValidate className="space-y-6" onSubmit={form.handleSubmit((v) => update.mutate({ ...v, website: v.website || undefined }))}>
            <FormSection title="Contact details">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <TextField control={form.control} name="email" label="Business email" type="email" required />
                <TextField control={form.control} name="phone" label="Phone" required />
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
      </Can>
    </>
  )
}

export default function OrganizationPage() {
  const q = useOrganization()
  return <div className="space-y-6"><PageHeader title="Organization" className="mb-0" /><QueryBoundary skeleton={<FormSkeleton />} query={q}>{(org) => <Profile org={org} />}</QueryBoundary></div>
}
