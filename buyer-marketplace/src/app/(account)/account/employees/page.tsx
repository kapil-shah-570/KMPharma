"use client"

import { Suspense } from "react"
import { MoreHorizontal, Pencil, Send, UserCheck, UserX, Trash2 } from "lucide-react"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { ConfirmDialog } from "@/components/common/confirm-dialog"
import { DataTable } from "@/components/data-table/data-table"
import { DataToolbar, opts } from "@/components/data-table/toolbar"
import { employees } from "@/features/employees/api"
import { EmployeeDialog } from "@/features/employees/employee-dialog"
import { useListParams } from "@/hooks/use-list-params"
import { ago, initials } from "@/lib/format"
import { ROLE_LABELS } from "@/lib/permissions"
import { useAuthStore } from "@/stores/auth-store"

function Employees() {
  const { params, setParams } = useListParams({ sort: "name" })
  const list = employees.useList(params)
  const me = useAuthStore((s) => s.user)
  const disable = employees.useAction("disable", { success: "Employee disabled. Active sessions were signed out." })
  const enable = employees.useAction("enable", { success: "Employee re-enabled" })
  const resend = employees.useAction("resend-invite", { success: "Invitation re-sent" })
  const remove = employees.useRemove({ success: "Employee removed" })

  return (
    <>
      <DataToolbar params={params} setParams={setParams} searchPlaceholder="Search name or email…" filters={[
        { key: "role", label: "Role", options: Object.entries(ROLE_LABELS).map(([value, label]) => ({ value, label })) },
        { key: "status", label: "Status", options: opts(["active", "invited", "disabled"]) },
      ]} />
      <DataTable
        query={list}
        params={params}
        setParams={setParams}
        columns={[
          { key: "n", header: "Employee", sort: "name", cell: (e) => <div className="flex items-center gap-3"><Avatar className="size-8"><AvatarFallback className="text-xs">{initials(e.name)}</AvatarFallback></Avatar><div><p className="font-medium">{e.name}{e.id === me?.id && <span className="text-muted-foreground"> (you)</span>}</p><p className="text-xs text-muted-foreground">{e.email}</p></div></div> },
          { key: "r", header: "Role", cell: (e) => ROLE_LABELS[e.role] },
          { key: "p", header: "Permissions", hideOnMobile: true, cell: (e) => (e.role === "owner" ? "All" : `${e.permissions.length} granted`) },
          { key: "2fa", header: "2FA", hideOnMobile: true, cell: (e) => (e.twoFactorEnabled ? <StatusBadge tone="success" label="On" /> : <StatusBadge tone="warning" label="Off" />) },
          { key: "l", header: "Last login", hideOnMobile: true, cell: (e) => (e.lastLoginAt ? ago(e.lastLoginAt) : "Never") },
          { key: "s", header: "Status", cell: (e) => <StatusBadge status={e.status} /> },
          {
            key: "a", header: <span className="sr-only">Actions</span>, align: "right",
            cell: (e) => e.role !== "owner" && e.id !== me?.id && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" aria-label={`Actions for ${e.name}`}><MoreHorizontal /></Button></DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <EmployeeDialog employee={e} trigger={<DropdownMenuItem onSelect={(ev) => ev.preventDefault()}><Pencil /> Edit role & permissions</DropdownMenuItem>} />
                  {e.status === "invited" && <DropdownMenuItem onClick={() => resend.mutate({ id: e.id })}><Send /> Resend invitation</DropdownMenuItem>}
                  {e.status === "active" && <DropdownMenuItem onClick={() => disable.mutate({ id: e.id })}><UserX /> Disable access</DropdownMenuItem>}
                  {e.status === "disabled" && <DropdownMenuItem onClick={() => enable.mutate({ id: e.id })}><UserCheck /> Enable access</DropdownMenuItem>}
                  <DropdownMenuSeparator />
                  <ConfirmDialog title={`Remove ${e.name}?`} description="They lose access immediately. Their past activity remains in audit logs." destructive confirmLabel="Remove" onConfirm={() => remove.mutateAsync(e.id)}
                    trigger={<DropdownMenuItem variant="destructive" onSelect={(ev) => ev.preventDefault()}><Trash2 /> Remove</DropdownMenuItem>} />
                </DropdownMenuContent>
              </DropdownMenu>
            ),
          },
        ]}
        empty={{ title: "No employees yet", description: "Invite purchasers, approvers, pharmacists and finance staff with only the access they need." }}
      />
    </>
  )
}

export default function EmployeesPage() {
  return (
    <>
      <PageHeader title="Employees" description="Team accounts with role-based permissions and branch access." actions={<EmployeeDialog />} />
      <Suspense><Employees /></Suspense>
    </>
  )
}
