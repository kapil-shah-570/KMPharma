"use client"

import { useState } from "react"
import { z } from "zod"
import { Loader2, Pencil, Plus, Snowflake } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Form } from "@/components/ui/form"
import { FormSection } from "@/components/form/form-section"
import { SelectField, SwitchField, TextField } from "@/components/form/fields"
import { StatusBadge } from "@/components/common/status-badge"
import { DataTable } from "@/components/data-table/data-table"
import { AddressFields, emptyAddress } from "@/components/shared/address-fields"
import { AsyncCombobox } from "@/components/shared/async-combobox"
import { PickerField } from "@/components/shared/pickers"
import { warehouses } from "@/features/inventory/api"
import { useZodForm } from "@/hooks/use-zod-form"
import { addressSchema } from "@/lib/validators"
import type { Employee, Warehouse } from "@/types/domain"

const schema = z.object({
  name: z.string().min(2, "Required"),
  code: z.string().min(2, "Required").regex(/^[A-Z0-9-]+$/, "Uppercase letters, numbers and - only"),
  coldChain: z.boolean(),
  managerId: z.string().optional(),
  status: z.enum(["active", "inactive"]),
  address: addressSchema,
})

function WarehouseDialog({ wh }: { wh?: Warehouse }) {
  const [open, setOpen] = useState(false)
  const init = { name: wh?.name ?? "", code: wh?.code ?? "", coldChain: wh?.coldChain ?? false, managerId: wh?.managerId ?? "", status: wh?.status ?? "active", address: wh ? { ...emptyAddress, ...wh.address } : emptyAddress }
  const form = useZodForm(schema, init)
  const close = () => { setOpen(false); form.reset(init) }
  const create = warehouses.useCreate({ success: "Warehouse added", onSuccess: close })
  const update = warehouses.useUpdate({ success: "Warehouse updated", onSuccess: close })
  return (
    <Dialog open={open} onOpenChange={(o) => (o ? setOpen(true) : close())}>
      <DialogTrigger asChild>{wh ? <Button variant="ghost" size="icon" aria-label={`Edit ${wh.name}`}><Pencil /></Button> : <Button size="sm"><Plus /> Add warehouse</Button>}</DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader><DialogTitle>{wh ? "Edit warehouse" : "Add warehouse"}</DialogTitle></DialogHeader>
        <Form {...form}>
          <form noValidate className="space-y-4" onSubmit={form.handleSubmit((v) => { const body = { ...v, managerId: v.managerId || undefined }; if (wh) update.mutate({ id: wh.id, body }); else create.mutate(body) })}>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <TextField control={form.control} name="name" label="Name" required />
              <TextField control={form.control} name="code" label="Code" required placeholder="KTM-01" />
              <PickerField control={form.control} name="managerId" label="Warehouse manager" render={(v, on) => (
                <AsyncCombobox<Employee> endpoint="/company/employees" extraParams={{ status: "active" }} value={v} valueLabel={wh?.manager?.name} onChange={on} placeholder="Select employee…" toOption={(e) => ({ value: e.id, label: e.name, hint: e.email })} />
              )} />
              <SelectField control={form.control} name="status" label="Status" options={[{ value: "active", label: "Active" }, { value: "inactive", label: "Inactive" }]} />
            </div>
            <SwitchField control={form.control} name="coldChain" label="Cold storage (2–8°C)" description="Required to stock refrigerated products" />
            <AddressFields control={form.control} prefix="address" />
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

export default function WarehousesPage() {
  const list = warehouses.useList({ limit: 100 })
  return (
    <FormSection title="Warehouses" description="Storage locations for batch-level inventory. Assign warehouse staff in Employees.">
      <div className="mb-3 flex justify-end"><WarehouseDialog /></div>
      <DataTable
        query={list}
        columns={[
          { key: "n", header: "Warehouse", cell: (w) => <div><p className="inline-flex items-center gap-1 font-medium">{w.name} {w.coldChain && <Snowflake className="size-3.5 text-brand-600" aria-label="Cold storage" />}</p><p className="font-mono text-xs text-muted-foreground">{w.code}</p></div> },
          { key: "a", header: "Location", cell: (w) => `${w.address.city}, ${w.address.district}` },
          { key: "m", header: "Manager", hideOnMobile: true, cell: (w) => w.manager?.name ?? "—" },
          { key: "s", header: "Status", cell: (w) => <StatusBadge status={w.status} /> },
          { key: "x", header: <span className="sr-only">Edit</span>, align: "right", cell: (w) => <WarehouseDialog wh={w} /> },
        ]}
        empty={{ title: "No warehouses", description: "Add a warehouse before receiving stock." }}
      />
    </FormSection>
  )
}
