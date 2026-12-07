"use client"

import { useState } from "react"
import { Loader2, Lock, Pencil, Plus } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { PageHeader } from "@/components/common/page-header"
import { EmptyState, ErrorState, PageSkeleton } from "@/components/common/states"
import { roles } from "@/features/admin/admins"
import { num } from "@/lib/format"
import { PERMISSION_GROUPS } from "@/lib/permissions"
import type { AdminRoleDef } from "@/types/domain"

function RoleDialog({ role }: { role?: AdminRoleDef }) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState(role?.name ?? "")
  const [description, setDescription] = useState(role?.description ?? "")
  const [perms, setPerms] = useState<string[]>(role?.permissions ?? [])
  const create = roles.useCreate({ success: "Role created", onSuccess: () => setOpen(false) })
  const update = roles.useUpdate({ success: "Role updated; affected admins' sessions refreshed", onSuccess: () => setOpen(false) })
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (o) { setName(role?.name ?? ""); setDescription(role?.description ?? ""); setPerms(role?.permissions ?? []) } }}>
      <DialogTrigger asChild>{role ? <Button variant="ghost" size="icon" aria-label={`Edit ${role.name}`}><Pencil /></Button> : <Button><Plus /> New role</Button>}</DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader><DialogTitle>{role ? `Edit ${role.name}` : "New role"}</DialogTitle><DialogDescription>Changes require MFA confirmation and apply immediately to all admins with this role.</DialogDescription></DialogHeader>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1"><Label htmlFor="rn">Name</Label><Input id="rn" value={name} onChange={(e) => setName(e.target.value)} /></div>
          <div className="space-y-1"><Label htmlFor="rd">Description</Label><Input id="rd" value={description} onChange={(e) => setDescription(e.target.value)} /></div>
        </div>
        <div className="space-y-3">
          {PERMISSION_GROUPS.map((g) => (
            <fieldset key={g.label} className="rounded-lg border p-3">
              <legend className="px-1 text-sm font-medium">{g.label}</legend>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">{g.items.map((p) => <label key={p.key} className="flex items-center gap-2 text-sm"><Checkbox checked={perms.includes(p.key)} onCheckedChange={(c) => setPerms((x) => (c ? [...x, p.key] : x.filter((y) => y !== p.key)))} /> {p.label}</label>)}</div>
            </fieldset>
          ))}
        </div>
        <DialogFooter><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button disabled={name.length < 2 || !perms.length || create.isPending || update.isPending} onClick={() => (role ? update.mutate({ id: role.id, body: { name, description, permissions: perms } }) : create.mutate({ name, description, permissions: perms }))}>{(create.isPending || update.isPending) && <Loader2 className="animate-spin" />} Save</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export default function RolesPage() {
  const q = roles.useList({ limit: 100 })
  return (
    <>
      <PageHeader title="Roles & permissions" description="System roles map to the nine admin profiles; custom roles can narrow access further." actions={<RoleDialog />} />
      {q.isLoading ? <PageSkeleton rows={3} /> : q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data?.items.length ? <EmptyState title="No roles" /> : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {q.data.items.map((r) => (
            <Card key={r.id}>
              <CardHeader><CardTitle className="flex items-center gap-2 text-base">{r.name}{r.system && <Lock className="size-3.5 text-muted-foreground" aria-label="System role" />}</CardTitle><CardDescription>{r.description}</CardDescription><CardAction>{!r.system || r.key !== "super_admin" ? <RoleDialog role={r} /> : null}</CardAction></CardHeader>
              <CardContent className="text-sm text-muted-foreground">{r.key === "super_admin" ? "All permissions" : `${r.permissions.length} permissions`} · {num(r.userCount)} admins</CardContent>
            </Card>
          ))}
        </div>
      )}
    </>
  )
}
