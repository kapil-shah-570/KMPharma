"use client"

import { useState } from "react"
import { z } from "zod"
import { Loader2, Pencil, Plus, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Form } from "@/components/ui/form"
import { FormSection } from "@/components/form/form-section"
import { CheckboxField, TextField } from "@/components/form/fields"
import { ConfirmDialog } from "@/components/common/confirm-dialog"
import { StatusBadge } from "@/components/common/status-badge"
import { DataTable } from "@/components/data-table/data-table"
import { AddressFields, emptyAddress } from "@/components/shared/address-fields"
import { branches } from "@/features/organization/api"
import { useZodForm } from "@/hooks/use-zod-form"
import { addressSchema } from "@/lib/validators"
import type { Branch } from "@/types/domain"

const schema = z.object({ name: z.string().min(2, "Required"), phone: z.string().optional(), email: z.union([z.literal(""), z.email()]).optional(), isHeadOffice: z.boolean(), address: addressSchema })

function BranchDialog({ branch }: { branch?: Branch }) {
  const [open, setOpen] = useState(false)
  const init = { name: branch?.name ?? "", phone: branch?.phone ?? "", email: branch?.email ?? "", isHeadOffice: branch?.isHeadOffice ?? false, address: branch ? { ...emptyAddress, ...branch.address } : emptyAddress }
  const form = useZodForm(schema, init)
  const close = () => { setOpen(false); form.reset(init) }
  const create = branches.useCreate({ success: "Branch added", onSuccess: close })
  const update = branches.useUpdate({ success: "Branch updated", onSuccess: close })
  return (
    <Dialog open={open} onOpenChange={(o) => (o ? setOpen(true) : close())}>
      <DialogTrigger asChild>{branch ? <Button variant="ghost" size="icon" aria-label={`Edit ${branch.name}`}><Pencil /></Button> : <Button size="sm"><Plus /> Add branch</Button>}</DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader><DialogTitle>{branch ? "Edit branch" : "Add branch"}</DialogTitle></DialogHeader>
        <Form {...form}>
          <form noValidate className="space-y-4" onSubmit={form.handleSubmit((v) => (branch ? update.mutate({ id: branch.id, body: v }) : create.mutate(v)))}>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <TextField control={form.control} name="name" label="Branch name" required />
              <TextField control={form.control} name="phone" label="Phone" />
              <TextField control={form.control} name="email" label="Email" type="email" />
            </div>
            <AddressFields control={form.control} prefix="address" />
            <CheckboxField control={form.control} name="isHeadOffice" label="Head office" />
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

export default function BranchesPage() {
  const list = branches.useList({ limit: 100 })
  const remove = branches.useRemove({ success: "Branch removed" })
  return (
    <FormSection title="Branches" description="Offices and sales branches of your company.">
      <div className="mb-3 flex justify-end"><BranchDialog /></div>
      <DataTable
        query={list}
        columns={[
          { key: "n", header: "Branch", cell: (b) => <span className="font-medium">{b.name} {b.isHeadOffice && <StatusBadge tone="primary" label="Head office" className="ml-1" />}</span> },
          { key: "a", header: "Address", cell: (b) => [b.address.line1, b.address.city, b.address.district].join(", ") },
          { key: "c", header: "Contact", hideOnMobile: true, cell: (b) => <span className="text-sm">{b.phone}{b.email ? ` · ${b.email}` : ""}</span> },
          {
            key: "x", header: <span className="sr-only">Actions</span>, align: "right",
            cell: (b) => <div className="flex justify-end"><BranchDialog branch={b} /><ConfirmDialog title={`Remove ${b.name}?`} destructive confirmLabel="Remove" onConfirm={() => remove.mutateAsync(b.id)} trigger={<Button variant="ghost" size="icon" aria-label={`Remove ${b.name}`}><Trash2 /></Button>} /></div>,
          },
        ]}
        empty={{ title: "No branches" }}
      />
    </FormSection>
  )
}
