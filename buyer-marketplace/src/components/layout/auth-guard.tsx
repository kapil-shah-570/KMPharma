"use client"

import { useEffect } from "react"
import { usePathname, useRouter } from "next/navigation"
import { FullScreenLoader } from "@/components/common/states"
import { useAuthStore } from "@/stores/auth-store"

/** Pages an unverified organization may still use (to complete verification). */
const ALLOWED_WHILE_PENDING = ["/account/organization", "/account/settings", "/account/support"]

export function AuthGuard({ children }: { children: React.ReactNode }) {
  const { status, organization } = useAuthStore()
  const router = useRouter()
  const pathname = usePathname()
  const os = organization?.status
  const allowed = ALLOWED_WHILE_PENDING.some((p) => pathname.startsWith(p))
  const redirect = os === "suspended" ? "/suspended" : (os === "pending" || os === "rejected") && !allowed ? "/pending-approval" : null

  useEffect(() => {
    if (status === "unauthenticated") router.replace(`/login?next=${encodeURIComponent(pathname)}`)
    else if (status === "authenticated" && redirect) router.replace(redirect)
  }, [status, redirect, router, pathname])

  if (status !== "authenticated" || redirect) return <FullScreenLoader />
  return <>{children}</>
}
