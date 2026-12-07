"use client"

import { useEffect } from "react"
import { refreshAccessToken } from "@/lib/api/client"
import { authApi } from "@/features/auth/api"
import { useAuthStore } from "@/stores/auth-store"

export function AuthProvider({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    const { status, setStatus, setSession, clear } = useAuthStore.getState()
    if (status !== "idle") return
    setStatus("loading")
    ;(async () => {
      const token = await refreshAccessToken()
      if (!token) return clear()
      try {
        const me = await authApi.me()
        setSession({ accessToken: token, user: me.user })
      } catch {
        clear()
      }
    })()
  }, [])
  return <>{children}</>
}
