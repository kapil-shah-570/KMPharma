"use client"

import { useEffect } from "react"
import { refreshAccessToken } from "@/lib/api/client"
import { authApi } from "@/features/auth/api"
import { useAuthStore } from "@/stores/auth-store"

/** Restores the session on first load using the httpOnly refresh cookie. */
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
        setSession({ accessToken: token, ...me })
      } catch {
        clear()
      }
    })()
  }, [])
  return <>{children}</>
}
