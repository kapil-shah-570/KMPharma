"use client"

import { Suspense, useState } from "react"
import Link from "next/link"
import { Loader2, MoreHorizontal, UserPlus } from "lucide-react"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { ConfirmDialog } from "@/components/common/confirm-dialog"
import { DataTable } from "@/components/data-table/data-table"
import { DataToolbar, opts } from "@/components/data-table/toolbar"
import { admins, roles } from "@/features/admin/admins"
import { useListParams } from "@/hooks/use-list-params"
import { ago, initials } from "@/lib/format"
import { ROLE_LABELS } from "@/lib/permissions"
import { emailSchema } from "@/lib/validators"
import { useAuthStore } from "@/stores/auth-store"
import type { AdminUser } from "@/types/domain"

function Invite() {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState("")
  const [email, setEmail] = useState("")
  const [roleId, setRole] = useState("")
  const rl = roles.useList({ limit: 100 }, { enabled: open })
  const create = admins.useCreate({ success: "Invitation sent. The administrator must enrol 2FA on first sign-in.", onSuccess: () => setOpen(false) })
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button><UserPlus /> Invite administrator</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Invite administrator</DialogTitle><DialogDescription>Grant the least privilege needed. Requires MFA confirmation.</DialogDescription></DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1"><Label htmlFor="in">Name</Label><Input id="in" value={name} onChange={(e) => setName(e.target.value)} /></div>
          <div className="space-y-1"><Label htmlFor="ie">Email</Label><Input id="ie" type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
          <div className="space-y-1"><Label>Role</Label><Select value={roleId} onValueChange={setRole}><SelectTrigger className="w-full"><SelectValue placeholder="Select role" /></SelectTrigger><SelectContent>{rl.data?.items.map((r) => <SelectItem key={r.id} value={r.id}>{r.name} · {r.permissions.length} permissions</SelectItem>)}</SelectContent></Select></div>
        </div>
        <DialogFooter><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button disabled={name.length < 2 || !emailSchema.safeParse(email).success || !roleId || create.isPending} onClick={() => create.mutate({ name, email, roleId })}>{create.isPending && <Loader2 className="animate-spin" />} Send invitation</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function ChangeRole({ a, onClose }: { a?: AdminUser; onClose: () => void }) {
  const rl = roles.useList({ limit: 100 }, { enabled: !!a })
  const [roleId, setRole] = useState("")
  const update = admins.useAction<{ roleId: string }>("role", { success: "Role changed. Active sessions refreshed.", onSuccess: onClose })
  return (
    <Dialog open={!!a} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>Change role — {a?.name}</DialogTitle></DialogHeader>
        <Select value={roleId} onValueChange={setRole}><SelectTrigger className="w-full"><SelectValue placeholder="Select role" /></SelectTrigger><SelectContent>{rl.data?.items.map((r) => <SelectItem key={r.id} value={r.id}>{r.name}</SelectItem>)}</SelectContent></Select>
        <DialogFooter><Button variant="outline" onClick={onClose}>Cancel</Button><Button disabled={!roleId || update.isPending} onClick={() => a && update.mutate({ id: a.id, body: { roleId } })}>Change role</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function Admins() {
  const { params, setParams } = useListParams({ sort: "name" })
  const list = admins.useList(params)
  const me = useAuthStore((s) => s.user?.id)
  const suspend = admins.useAction<{ reason: string }>("suspend", { success: "Administrator suspended and signed out everywhere" })
  const reactivate = admins.useAction<{ reason: string }>("reactivate", { success: "Administrator reactivated" })
  const resetMfa = admins.useAction<{ reason: string }>("reset-mfa", { success: "2FA reset; re-enrolment required at next sign-in" })
  const resend = admins.useAction("resend-invite", { success: "Invitation re-sent" })
  const revoke = admins.useAction("revoke-sessions", { success: "All sessions revoked" })
  const [changing, setChanging] = useState<AdminUser>()
  return (
    <>
      <DataToolbar params={params} setParams={setParams} searchPlaceholder="Name or email…" filters={[{ key: "role", label: "Role", options: Object.entries(ROLE_LABELS).map(([value, label]) => ({ value, label })) }, { key: "status", label: "Status", options: opts(["active", "invited", "suspended"]) }]} />
      <DataTable query={list} params={params} setParams={setParams} rowHref={(a) => `/admins/${a.id}`} columns={[
        { key: "n", header: "Administrator", cell: (a) => <div className="flex items-center gap-3"><Avatar className="size-8"><AvatarFallback className="text-xs">{initials(a.name)}</AvatarFallback></Avatar><div><Link href={`/admins/${a.id}`} className="font-medium hover:underline">{a.name}{a.id === me && <span className="text-muted-foreground"> (you)</span>}</Link><p className="text-xs text-muted-foreground">{a.email}</p></div></div> },
        { key: "r", header: "Role", cell: (a) => ROLE_LABELS[a.role] ?? a.role },
        { key: "m", header: "2FA", cell: (a) => (a.twoFactorEnabled ? <StatusBadge tone="success" label="Enrolled" /> : <StatusBadge tone="warning" label="Pending" />) },
        { key: "l", header: "Last login", hideOnMobile: true, cell: (a) => (a.lastLoginAt ? `${ago(a.lastLoginAt)}${a.lastLoginIp ? ` · ${a.lastLoginIp}` : ""}` : "Never") },
        { key: "s", header: "Status", cell: (a) => <StatusBadge status={a.status} /> },
        { key: "x", header: <span className="sr-only">Actions</span>, align: "right", cell: (a) => a.id !== me && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" aria-label={`Actions for ${a.name}`}><MoreHorizontal /></Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem asChild><Link href={`/admins/${a.id}`}>View activity</Link></DropdownMenuItem>
              <DropdownMenuItem onClick={() => setChanging(a)}>Change role</DropdownMenuItem>
              {a.status === "invited" && <DropdownMenuItem onClick={() => resend.mutate({ id: a.id })}>Resend invitation</DropdownMenuItem>}
              <DropdownMenuItem onClick={() => revoke.mutate({ id: a.id })}>Revoke all sessions</DropdownMenuItem>
              <ConfirmDialog title="Reset 2FA?" description="Use only after verifying identity out-of-band (e.g. video call)." destructive confirmLabel="Reset 2FA" reasonLabel="Identity verification notes" onConfirm={(r) => resetMfa.mutateAsync({ id: a.id, body: { reason: r! } })} trigger={<DropdownMenuItem onSelect={(e) => e.preventDefault()}>Reset 2FA</DropdownMenuItem>} />
              <DropdownMenuSeparator />
              {a.status !== "suspended" ? <ConfirmDialog title={`Suspend ${a.name}?`} description="Access is revoked immediately." destructive confirmLabel="Suspend" reasonLabel="Reason" onConfirm={(r) => suspend.mutateAsync({ id: a.id, body: { reason: r! } })} trigger={<DropdownMenuItem variant="destructive" onSelect={(e) => e.preventDefault()}>Suspend</DropdownMenuItem>} />
                : <ConfirmDialog title={`Reactivate ${a.name}?`} confirmLabel="Reactivate" reasonLabel="Reason" onConfirm={(r) => reactivate.mutateAsync({ id: a.id, body: { reason: r! } })} trigger={<DropdownMenuItem onSelect={(e) => e.preventDefault()}>Reactivate</DropdownMenuItem>} />}
            </DropdownMenuContent>
          </DropdownMenu>
        ) },
      ]} empty={{ title: "No administrators" }} />
      <ChangeRole a={changing} onClose={() => setChanging(undefined)} />
    </>
  )
}

export default function AdminsPage() { return <><PageHeader title="Administrators" description="Admin accounts, roles and access." actions={<Invite />} /><Suspense><Admins /></Suspense></> }
