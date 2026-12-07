"use client"

import { useEffect } from "react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import { Clock, Loader2, RefreshCw, XCircle } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { StatusBadge } from "@/components/common/status-badge"
import { LicenseManager } from "@/components/shared/license-manager"
import { SessionGate } from "@/features/auth/session-gate"
import { orgApi, useOrganization } from "@/features/organization/api"
import { useApiMutation } from "@/lib/api/resource"
import { useAuthStore } from "@/stores/auth-store"

function Pending() {
  const router = useRouter()
  const org = useOrganization()
  const setOrganization = useAuthStore((s) => s.setOrganization)
  const resubmit = useApiMutation(() => orgApi.submitVerification(), {
    success: "Resubmitted for verification",
    invalidate: ["organization"],
    onSuccess: setOrganization,
  })
  const status = org.data?.status

  useEffect(() => {
    if (status === "verified" || status === "expired") {
      toast.success("Your company has been verified")
      router.replace("/account")
    }
    if (status === "suspended") router.replace("/suspended")
  }, [status, router])

  const rejected = status === "rejected"

  return (
    <div className="space-y-6">
      <div className="space-y-3 text-center">
        <div className={`mx-auto flex size-12 items-center justify-center rounded-full ${rejected ? "bg-red-50 text-destructive" : "bg-amber-50 text-amber-700"}`}>
          {rejected ? <XCircle /> : <Clock />}
        </div>
        <h1 className="text-2xl font-semibold">{rejected ? "Verification needs attention" : "Verification in progress"}</h1>
        <p className="text-sm text-muted-foreground">
          {rejected
            ? "Our compliance team couldn't approve your application. Fix the issues below and resubmit."
            : "Our compliance team is reviewing your organization and licenses. You can browse the marketplace meanwhile; purchasing and wholesale prices unlock once you're verified."}
        </p>
        {org.data && <div className="flex justify-center"><StatusBadge status={org.data.status} /></div>}
        {rejected && org.data?.statusReason && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-destructive">{org.data.statusReason}</p>}
      </div>
      <div className="rounded-xl border p-4">
        <h2 className="mb-3 font-medium">License & regulatory documents</h2>
        <LicenseManager />
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        <Button variant="outline" onClick={() => org.refetch()} disabled={org.isFetching}>
          {org.isFetching ? <Loader2 className="animate-spin" /> : <RefreshCw />} Check status
        </Button>
        <Button asChild variant="ghost"><Link href="/">Browse marketplace</Link></Button>
        {rejected && <Button onClick={() => resubmit.mutate(undefined)} disabled={resubmit.isPending}>{resubmit.isPending && <Loader2 className="animate-spin" />} Resubmit for verification</Button>}
      </div>
    </div>
  )
}

export default function PendingApprovalPage() {
  return <SessionGate><Pending /></SessionGate>
}
