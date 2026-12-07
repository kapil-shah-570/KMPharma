"use client"

import { useEffect, useState } from "react"
import { z } from "zod"
import { Loader2, UserPlus } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Form, FormLabel } from "@/components/ui/form"
import { SelectField, TextField } from "@/components/form/fields"
import { warehouses } from "@/features/inventory/api"
import { useZodForm } from "@/hooks/use-zod-form"
import { PERMISSION_GROUPS, ROLE_LABELS, ROLE_PRESETS } from "@/lib/permissions"
import { emailSchema } from "@/lib/validators"
import type { Employee, Role } from "@/types/domain"
import { employees } from "./api"

const ROLES = (Object.keys(ROLE_LABELS) as Role[]).filter((r) => r !== "owner")

const schema = z.object({
  name: z.string().min(2, "Required"),
  email: emailSchema,
  role: z.enum(["sales_manager", "product_manager", "inventory_manager", "warehouse_manager", "finance_manager", "order_manager", "customer_support", "owner"]),
  permissions: z.array(z.string()).min(1, "Grant at least one permission"),
  warehouseIds: z.array(z.string()),
})

export function EmployeeDialog({ employee, trigger }: { employee?: Employee; trigger?: React.ReactNode }) {
  const [open, setOpen] = useState(false)
  const init = {
    name: employee?.name ?? "", email: employee?.email ?? "", role: employee?.role ?? "sales_manager",
    permissions: employee?.permissions ?? ROLE_PRESETS.sales_manager, warehouseIds: employee?.warehouseIds ?? [],
  }
  const form = useZodForm(schema, init)
  const whs = warehouses.useList({ limit: 100 }, { enabled: open })
  const close = () => { setOpen(false); form.reset(init) }
  const invite = employees.useCreate({ success: "Invitation sent", onSuccess: close })
  const update = employees.useUpdate({ success: "Permissions updated", onSuccess: close })
  const perms = form.watch("permissions")
  const role = form.watch("role")
  const whIds = form.watch("warehouseIds")
  // New invites: switching role applies that role's preset. Edits keep custom permissions.
  useEffect(() => {
    if (!employee && open) form.setValue("permissions", ROLE_PRESETS[role as Role])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role])
  const toggle = (p: string, on: boolean) => form.setValue("permissions", on ? [...perms, p] : perms.filter((x) => x !== p), { shouldValidate: true })

  return (
    <Dialog open={open} onOpenChange={(o) => (o ? setOpen(true) : close())}>
      <DialogTrigger asChild>{trigger ?? <Button><UserPlus /> Invite employee</Button>}</DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{employee ? `Edit ${employee.name}` : "Invite employee"}</DialogTitle>
          <DialogDescription>Roles apply a permission preset; you can fine-tune individual permissions.</DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form
            noValidate
            className="space-y-5"
            onSubmit={form.handleSubmit((v) => (employee ? update.mutate({ id: employee.id, body: { role: v.role, permissions: v.permissions, warehouseIds: v.warehouseIds } }) : invite.mutate(v)))}
          >
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <TextField control={form.control} name="name" label="Name" required disabled={!!employee} />
              <TextField control={form.control} name="email" label="Email" type="email" required disabled={!!employee} />
              <div>
                <SelectField
                  control={form.control}
                  name="role"
                  label="Role"
                  required
                  options={ROLES.map((r) => ({ value: r, label: ROLE_LABELS[r] }))}
                />
              </div>
            </div>
            <Button type="button" variant="link" size="sm" className="h-auto p-0" onClick={() => form.setValue("permissions", ROLE_PRESETS[role as Role], { shouldValidate: true })}>
              Reset permissions to {ROLE_LABELS[role as Role]} defaults
            </Button>
            <div className="space-y-4">
              {PERMISSION_GROUPS.map((g) => (
                <fieldset key={g.label} className="rounded-lg border p-3">
                  <legend className="px-1 text-sm font-medium">{g.label}</legend>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {g.items.map((p) => (
                      <label key={p.key} className="flex items-center gap-2 text-sm">
                        <Checkbox checked={perms.includes(p.key)} onCheckedChange={(c) => toggle(p.key, !!c)} /> {p.label}
                      </label>
                    ))}
                  </div>
                </fieldset>
              ))}
              {form.formState.errors.permissions && <p className="text-sm text-destructive">{form.formState.errors.permissions.message}</p>}
            </div>
            {(perms.includes("inventory:read") || perms.includes("logistics:read")) && (
              <div className="space-y-2">
                <FormLabel>Warehouse access</FormLabel>
                <p className="text-xs text-muted-foreground">Leave all unchecked for access to every warehouse.</p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {whs.data?.items.map((w) => (
                    <label key={w.id} className="flex items-center gap-2 text-sm">
                      <Checkbox checked={whIds.includes(w.id)} onCheckedChange={(c) => form.setValue("warehouseIds", c ? [...whIds, w.id] : whIds.filter((x) => x !== w.id))} /> {w.name}
                    </label>
                  ))}
                </div>
              </div>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={close}>Cancel</Button>
              <Button type="submit" disabled={invite.isPending || update.isPending}>{(invite.isPending || update.isPending) && <Loader2 className="animate-spin" />} {employee ? "Save" : "Send invitation"}</Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  )
}
