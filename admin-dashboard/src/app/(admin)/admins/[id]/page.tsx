"use client"

import { use } from "react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { QueryBoundary } from "@/components/common/states"
import { DataTable } from "@/components/data-table/data-table"
import { Facts } from "@/components/admin/facts"
import { admins, loginEvents } from "@/features/admin/admins"
import { audit } from "@/features/admin/shared"
import { dateTime, humanize } from "@/lib/format"
import { PERMISSION_GROUPS, ROLE_LABELS } from "@/lib/permissions"

export default function AdminDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const q = admins.useOne(id)
  const activity = audit.useList({ actorId: id, limit: 50, sort: "-createdAt" })
  const logins = loginEvents.useList({ userId: id, limit: 50, sort: "-createdAt" })
  return (
    <QueryBoundary query={q}>
      {(a) => (
        <>
          <PageHeader title={<span className="flex items-center gap-2">{a.name} <StatusBadge status={a.status} /></span>} description={`${a.email} · ${ROLE_LABELS[a.role]}`} />
          <Card className="mb-6"><CardContent><Facts cols={4} items={[["Role", ROLE_LABELS[a.role]], ["2FA", a.twoFactorEnabled ? "Enrolled" : "Pending"], ["Last login", a.lastLoginAt ? `${dateTime(a.lastLoginAt)} · ${a.lastLoginIp ?? ""}` : "Never"], ["Created", dateTime(a.createdAt)]]} /></CardContent></Card>
          <Tabs defaultValue="activity">
            <TabsList><TabsTrigger value="activity">Admin activity</TabsTrigger><TabsTrigger value="logins">Login history</TabsTrigger><TabsTrigger value="access">Effective access</TabsTrigger></TabsList>
            <TabsContent value="activity" className="mt-4">
              <DataTable query={activity} columns={[
                { key: "d", header: "When", cell: (e) => dateTime(e.createdAt) },
                { key: "a", header: "Action", cell: (e) => <span className="font-medium">{humanize(e.action)}</span> },
                { key: "t", header: "Target", cell: (e) => `${humanize(e.entity.type)} · ${e.entity.label ?? e.entity.id}` },
                { key: "r", header: "Reason", hideOnMobile: true, cell: (e) => <span className="line-clamp-1 max-w-72 text-sm">{e.reason ?? "—"}</span> },
                { key: "ip", header: "IP", hideOnMobile: true, cell: (e) => e.ip ?? "—" },
              ]} empty={{ title: "No activity" }} />
            </TabsContent>
            <TabsContent value="logins" className="mt-4">
              <DataTable query={logins} columns={[
                { key: "d", header: "When", cell: (l) => dateTime(l.createdAt) },
                { key: "r", header: "Result", cell: (l) => (l.success ? <StatusBadge tone="success" label="Success" /> : <StatusBadge tone="danger" label={l.reason ?? "Failed"} />) },
                { key: "m", header: "MFA", cell: (l) => (l.mfa ? "Yes" : "No") },
                { key: "ip", header: "IP / location", cell: (l) => `${l.ip}${l.location ? ` · ${l.location}` : ""}` },
                { key: "ua", header: "Device", hideOnMobile: true, cell: (l) => <span className="line-clamp-1 max-w-72 text-xs">{l.userAgent}</span> },
              ]} empty={{ title: "No logins" }} />
            </TabsContent>
            <TabsContent value="access" className="mt-4">
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {PERMISSION_GROUPS.map((g) => (
                  <Card key={g.label}><CardHeader><CardTitle className="text-sm">{g.label}</CardTitle></CardHeader><CardContent className="space-y-1 text-sm">{g.items.map((p) => <p key={p.key} className={a.role === "super_admin" || a.permissions.includes(p.key) ? "" : "text-muted-foreground line-through"}>{p.label}</p>)}</CardContent></Card>
                ))}
              </div>
            </TabsContent>
          </Tabs>
        </>
      )}
    </QueryBoundary>
  )
}
