"use client"

import { useEffect } from "react"
import { usePathname, useRouter } from "next/navigation"
import { FullScreenLoader } from "@/components/common/states"
import { useAuthStore } from "@/stores/auth-store"

export function AuthGuard({ children }: { children: React.ReactNode }) {
  const { status, user } = useAuthStore()
  const router = useRouter()
  const pathname = usePathname()
  const blocked = user?.status === "suspended"
  useEffect(() => {
    if (status === "unauthenticated") router.replace(`/login?next=${encodeURIComponent(pathname)}`)
    else if (status === "authenticated" && blocked) router.replace("/login?reason=suspended")
  }, [status, blocked, router, pathname])
  if (status !== "authenticated" || blocked) return <FullScreenLoader />
  return <>{children}</>
}
