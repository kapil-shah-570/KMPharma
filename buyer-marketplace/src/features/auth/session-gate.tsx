"use client"

import { useEffect } from "react"
import { useRouter } from "next/navigation"
import { FullScreenLoader } from "@/components/common/states"
import { useAuthStore } from "@/stores/auth-store"

/** Requires a session but not an approved organization (status pages). */
export function SessionGate({ children }: { children: React.ReactNode }) {
  const status = useAuthStore((s) => s.status)
  const router = useRouter()
  useEffect(() => {
    if (status === "unauthenticated") router.replace("/login")
  }, [status, router])
  if (status !== "authenticated") return <FullScreenLoader />
  return <>{children}</>
}
