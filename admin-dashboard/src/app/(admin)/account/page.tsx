"use client"

import Link from "next/link"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { PageHeader } from "@/components/common/page-header"
import { Facts } from "@/components/admin/facts"
import { dateTime } from "@/lib/format"
import { ROLE_LABELS } from "@/lib/permissions"
import { useAuthStore } from "@/stores/auth-store"

export default function AccountPage() {
  const u = useAuthStore((s) => s.user)
  if (!u) return null
  return (
    <>
      <PageHeader title="My account" actions={<Button asChild variant="outline"><Link href="/account/security">Security & sessions</Link></Button>} />
      <Card><CardHeader><CardTitle className="text-base">Profile</CardTitle></CardHeader><CardContent>
        <Facts cols={3} items={[["Name", u.name], ["Email", u.email], ["Role", ROLE_LABELS[u.role]], ["Two-factor", u.twoFactorEnabled ? "Enrolled" : "Not enrolled"], ["Last login", u.lastLoginAt ? `${dateTime(u.lastLoginAt)}${u.lastLoginIp ? ` · ${u.lastLoginIp}` : ""}` : "—"], ["Permissions", u.role === "super_admin" ? "All" : String(u.permissions.length)]]} />
        <p className="mt-4 text-xs text-muted-foreground">Name, email and role changes are made by a Super Admin.</p>
      </CardContent></Card>
    </>
  )
}
