"use client"

import { Suspense, useState } from "react"
import { z } from "zod"
import { Loader2, Pencil, Plus } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Form } from "@/components/ui/form"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { Can } from "@/components/common/can"
import { DataTable } from "@/components/data-table/data-table"
import { DataToolbar } from "@/components/data-table/toolbar"
import { SelectField, SwitchField, TextField } from "@/components/form/fields"
import { deliveryPartners } from "@/features/logistics/api"
import { useListParams } from "@/hooks/use-list-params"
import { useZodForm } from "@/hooks/use-zod-form"
import { emailSchema, phoneSchema } from "@/lib/validators"
import { PERMISSIONS } from "@/lib/permissions"
import type { DeliveryPartner } from "@/types/domain"

const schema = z.object({
  name: z.string().min(2, "Required"),
  contactName: z.string().optional(),
  phone: phoneSchema,
  email: z.union([z.literal(""), emailSchema]).optional(),
  coldChainCapable: z.boolean(),
  trackingUrlTemplate: z.string().refine((v) => !v || (v.startsWith("https://") && v.includes("{tracking}")), "Must be an https URL containing {tracking}").optional(),
  status: z.enum(["active", "inactive"]),
})

function PartnerDialog({ partner }: { partner?: DeliveryPartner }) {
  const [open, setOpen] = useState(false)
  const init = { name: partner?.name ?? "", contactName: partner?.contactName ?? "", phone: partner?.phone ?? "", email: partner?.email ?? "", coldChainCapable: partner?.coldChainCapable ?? false, trackingUrlTemplate: partner?.trackingUrlTemplate ?? "", status: partner?.status ?? "active" }
  const form = useZodForm(schema, init)
  const close = () => { setOpen(false); form.reset(init) }
  const create = deliveryPartners.useCreate({ success: "Partner added", onSuccess: close })
  const update = deliveryPartners.useUpdate({ success: "Partner updated", onSuccess: close })
  return (
    <Dialog open={open} onOpenChange={(o) => (o ? setOpen(true) : close())}>
      <DialogTrigger asChild>{partner ? <Button variant="ghost" size="icon" aria-label={`Edit ${partner.name}`}><Pencil /></Button> : <Button><Plus /> Add partner</Button>}</DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>{partner ? "Edit delivery partner" : "Add delivery partner"}</DialogTitle></DialogHeader>
        <Form {...form}>
          <form noValidate className="space-y-4" onSubmit={form.handleSubmit((v) => (partner ? update.mutate({ id: partner.id, body: v }) : create.mutate(v)))}>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <TextField control={form.control} name="name" label="Company name" required />
              <TextField control={form.control} name="contactName" label="Contact person" />
              <TextField control={form.control} name="phone" label="Phone" required />
              <TextField control={form.control} name="email" label="Email" type="email" />
              <TextField control={form.control} name="trackingUrlTemplate" label="Tracking URL template" placeholder="https://carrier.com/track/{tracking}" className="sm:col-span-2" />
              <SelectField control={form.control} name="status" label="Status" options={[{ value: "active", label: "Active" }, { value: "inactive", label: "Inactive" }]} />
            </div>
            <SwitchField control={form.control} name="coldChainCapable" label="Cold-chain capable" description="Certified for 2–8°C transport" />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={close}>Cancel</Button>
              <Button type="submit" disabled={create.isPending || update.isPending}>{(create.isPending || update.isPending) && <Loader2 className="animate-spin" />} Save</Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  )
}

function Partners() {
  const { params, setParams } = useListParams()
  const list = deliveryPartners.useList(params)
  return (
    <>
      <PageHeader title="Delivery partners" description="Couriers and logistics providers you ship with." actions={<Can permission={PERMISSIONS.logisticsWrite}><PartnerDialog /></Can>} />
      <DataToolbar params={params} setParams={setParams} searchPlaceholder="Search partners…" />
      <DataTable
        query={list}
        params={params}
        setParams={setParams}
        columns={[
          { key: "n", header: "Partner", cell: (p) => <div><p className="font-medium">{p.name}</p><p className="text-xs text-muted-foreground">{p.contactName}</p></div> },
          { key: "c", header: "Contact", cell: (p) => <div className="text-sm"><p>{p.phone}</p><p className="text-muted-foreground">{p.email}</p></div> },
          { key: "cc", header: "Cold chain", cell: (p) => (p.coldChainCapable ? <StatusBadge tone="info" label="Capable" /> : "—") },
          { key: "s", header: "Status", cell: (p) => <StatusBadge status={p.status} /> },
          { key: "a", header: <span className="sr-only">Edit</span>, align: "right", cell: (p) => <Can permission={PERMISSIONS.logisticsWrite}><PartnerDialog partner={p} /></Can> },
        ]}
        empty={{ title: "No delivery partners" }}
      />
    </>
  )
}

export default function PartnersPage() {
  return <Suspense><Partners /></Suspense>
}
