"use client"

import { useState } from "react"
import { z } from "zod"
import { Loader2, MapPin, Pencil, Plus, Star, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle, CardAction } from "@/components/ui/card"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Form } from "@/components/ui/form"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { ConfirmDialog } from "@/components/common/confirm-dialog"
import { EmptyState, ErrorState, PageSkeleton } from "@/components/common/states"
import { CheckboxField, SelectField, TextField } from "@/components/form/fields"
import { AddressFields, emptyAddress } from "@/components/shared/address-fields"
import { addresses, branches } from "@/features/organization/api"
import { useZodForm } from "@/hooks/use-zod-form"
import { addressSchema, phoneSchema } from "@/lib/validators"
import type { Branch, DeliveryAddress } from "@/types/domain"

const branchSchema = z.object({ name: z.string().min(2, "Required"), code: z.string().regex(/^[A-Z0-9-]{2,12}$/, "2–12 uppercase letters/numbers"), phone: z.string().optional(), email: z.union([z.literal(""), z.email()]).optional(), licenseNumber: z.string().optional(), isDefault: z.boolean(), status: z.enum(["active", "inactive"]), address: addressSchema })

function BranchDialog({ branch }: { branch?: Branch }) {
  const [open, setOpen] = useState(false)
  const init = { name: branch?.name ?? "", code: branch?.code ?? "", phone: branch?.phone ?? "", email: branch?.email ?? "", licenseNumber: branch?.licenseNumber ?? "", isDefault: branch?.isDefault ?? false, status: branch?.status ?? "active", address: branch ? { ...emptyAddress, ...branch.address } : emptyAddress }
  const form = useZodForm(branchSchema, init)
  const close = () => { setOpen(false); form.reset(init) }
  const create = branches.useCreate({ success: "Branch added", onSuccess: close })
  const update = branches.useUpdate({ success: "Branch updated", onSuccess: close })
  return (
    <Dialog open={open} onOpenChange={(o) => (o ? setOpen(true) : close())}>
      <DialogTrigger asChild>{branch ? <Button variant="ghost" size="icon" aria-label={`Edit ${branch.name}`}><Pencil /></Button> : <Button><Plus /> Add branch</Button>}</DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader><DialogTitle>{branch ? "Edit branch" : "Add branch"}</DialogTitle></DialogHeader>
        <Form {...form}>
          <form noValidate className="space-y-4" onSubmit={form.handleSubmit((v) => (branch ? update.mutate({ id: branch.id, body: v }) : create.mutate(v)))}>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <TextField control={form.control} name="name" label="Branch name" required />
              <TextField control={form.control} name="code" label="Code" required placeholder="KTM-01" />
              <TextField control={form.control} name="phone" label="Phone" />
              <TextField control={form.control} name="email" label="Email" type="email" />
              <TextField control={form.control} name="licenseNumber" label="Branch pharmacy license no." description="Each dispensing branch needs its own verified license." />
              <SelectField control={form.control} name="status" label="Status" options={[{ value: "active", label: "Active" }, { value: "inactive", label: "Inactive" }]} />
            </div>
            <AddressFields control={form.control} prefix="address" />
            <CheckboxField control={form.control} name="isDefault" label="Default branch for purchasing" />
            <DialogFooter><Button type="button" variant="outline" onClick={close}>Cancel</Button><Button type="submit" disabled={create.isPending || update.isPending}>{(create.isPending || update.isPending) && <Loader2 className="animate-spin" />} Save</Button></DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  )
}

const addrSchema = addressSchema.extend({ label: z.string().min(2, "Required"), contactName: z.string().min(2, "Required"), contactPhone: phoneSchema, isDefault: z.boolean() })

function AddressDialog({ branchId, address }: { branchId: string; address?: DeliveryAddress }) {
  const [open, setOpen] = useState(false)
  const init = { ...emptyAddress, label: "", contactName: "", contactPhone: "", isDefault: false, ...(address ?? {}) }
  const form = useZodForm(addrSchema, init)
  const close = () => { setOpen(false); form.reset(init) }
  const create = addresses.useCreate({ success: "Address added", onSuccess: close })
  const update = addresses.useUpdate({ success: "Address updated", onSuccess: close })
  return (
    <Dialog open={open} onOpenChange={(o) => (o ? setOpen(true) : close())}>
      <DialogTrigger asChild>{address ? <Button variant="ghost" size="icon" className="size-7" aria-label="Edit address"><Pencil className="size-3.5" /></Button> : <Button size="sm" variant="outline"><Plus /> Address</Button>}</DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader><DialogTitle>{address ? "Edit delivery address" : "New delivery address"}</DialogTitle></DialogHeader>
        <Form {...form}>
          <form noValidate className="space-y-4" onSubmit={form.handleSubmit((v) => (address ? update.mutate({ id: address.id, body: v }) : create.mutate({ ...v, branchId } as never)))}>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <TextField control={form.control} name="label" label="Label" required placeholder="Main store, OT pharmacy…" />
              <TextField control={form.control} name="contactName" label="Receiving contact" required />
              <TextField control={form.control} name="contactPhone" label="Contact phone" required />
            </div>
            <AddressFields control={form.control} prefix="" />
            <CheckboxField control={form.control} name="isDefault" label="Default for this branch" />
            <DialogFooter><Button type="button" variant="outline" onClick={close}>Cancel</Button><Button type="submit" disabled={create.isPending || update.isPending}>Save</Button></DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  )
}

function BranchCard({ b }: { b: Branch }) {
  const addr = addresses.useList({ branchId: b.id, limit: 50 })
  const removeAddr = addresses.useRemove({ success: "Address removed" })
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2 text-base">{b.name} <span className="font-mono text-xs text-muted-foreground">{b.code}</span>{b.isDefault && <StatusBadge tone="primary" label="Default" />}<StatusBadge status={b.status} /></CardTitle>
        <CardAction className="flex gap-1"><AddressDialog branchId={b.id} /><BranchDialog branch={b} /></CardAction>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <p className="text-muted-foreground">{[b.address.line1, b.address.city, b.address.district, b.address.province].join(", ")}{b.licenseNumber ? ` · License ${b.licenseNumber}` : ""}</p>
        <ul className="grid grid-cols-1 gap-2 md:grid-cols-2">
          {addr.data?.items.map((a) => (
            <li key={a.id} className="flex items-start gap-2 rounded-lg border p-3">
              <MapPin className="mt-0.5 size-4 shrink-0 text-primary" />
              <div className="min-w-0 flex-1"><p className="font-medium">{a.label} {a.isDefault && <Star className="inline size-3 fill-amber-400 text-amber-400" aria-label="Default" />}</p><p className="text-xs text-muted-foreground">{[a.line1, a.city, a.district].join(", ")} · {a.contactName}, {a.contactPhone}</p></div>
              <AddressDialog branchId={b.id} address={a} />
              <ConfirmDialog title="Remove address?" destructive confirmLabel="Remove" onConfirm={() => removeAddr.mutateAsync(a.id)} trigger={<Button variant="ghost" size="icon" className="size-7" aria-label="Remove address"><Trash2 className="size-3.5" /></Button>} />
            </li>
          ))}
        </ul>
        {addr.data?.items.length === 0 && <p className="text-xs text-amber-700">Add a delivery address to order for this branch.</p>}
      </CardContent>
    </Card>
  )
}

export default function BranchesPage() {
  const list = branches.useList({ limit: 100 })
  return (
    <>
      <PageHeader title="Branches & delivery addresses" description="Each branch has its own addresses, purchasing, inventory and reports." actions={<BranchDialog />} />
      {list.isLoading ? <PageSkeleton rows={2} /> : list.error ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !list.data?.items.length ? <EmptyState title="No branches" /> : (
        <div className="space-y-4">{list.data.items.map((b) => <BranchCard key={b.id} b={b} />)}</div>
      )}
    </>
  )
}
