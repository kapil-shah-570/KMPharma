"use client"

import { useEffect } from "react"
import { usePathname, useRouter } from "next/navigation"
import { FullScreenLoader } from "@/components/common/states"
import { useAuthStore } from "@/stores/auth-store"

/**
 * Client-side gate for the dashboard. Waits for session bootstrap,
 * then routes by organization status. Backend enforces the same rules.
 */
export function AuthGuard({ children }: { children: React.ReactNode }) {
  const { status, organization } = useAuthStore()
  const router = useRouter()
  const pathname = usePathname()

  const orgStatus = organization?.status
  const blockedRedirect =
    orgStatus === "pending" || orgStatus === "rejected" ? "/pending-approval" : orgStatus === "suspended" ? "/suspended" : null

  useEffect(() => {
    if (status === "unauthenticated") router.replace(`/login?next=${encodeURIComponent(pathname)}`)
    else if (status === "authenticated" && blockedRedirect) router.replace(blockedRedirect)
  }, [status, blockedRedirect, router, pathname])

  if (status !== "authenticated" || blockedRedirect) return <FullScreenLoader />
  return <>{children}</>
}
