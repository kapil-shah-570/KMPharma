"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { Ban } from "lucide-react"
import { Button } from "@/components/ui/button"
import { SessionGate } from "@/features/auth/session-gate"
import { authApi } from "@/features/auth/api"
import { useAuthStore } from "@/stores/auth-store"
import { env } from "@/lib/env"

function Suspended() {
  const org = useAuthStore((s) => s.organization)
  const clear = useAuthStore((s) => s.clear)
  const router = useRouter()
  return (
    <div className="mx-auto max-w-md space-y-4 text-center">
      <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-red-50 text-destructive"><Ban /></div>
      <h1 className="text-2xl font-semibold">Account suspended</h1>
      <p className="text-sm text-muted-foreground">
        {org?.legalName ?? "Your company"}&apos;s seller account has been suspended. Your listings are hidden and new orders are paused.
      </p>
      {org?.statusReason && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-destructive">Reason: {org.statusReason}</p>}
      <p className="text-sm text-muted-foreground">Contact marketplace compliance to resolve this.</p>
      <div className="flex justify-center gap-2">
        {env.supportEmail && <Button asChild variant="outline"><Link href={`mailto:${env.supportEmail}`}>Contact compliance</Link></Button>}
        <Button asChild variant="outline"><Link href="/support">Open support ticket</Link></Button>
        <Button variant="ghost" onClick={async () => { await authApi.logout().catch(() => {}); clear(); router.replace("/login") }}>Sign out</Button>
      </div>
    </div>
  )
}

export default function SuspendedPage() {
  return <SessionGate><Suspended /></SessionGate>
}
