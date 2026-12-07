"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { useQueryClient } from "@tanstack/react-query"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { authApi } from "@/features/auth/api"
import { refreshAccessToken } from "@/lib/api/client"
import { disconnectSocket } from "@/lib/socket"
import { useAuthStore } from "@/stores/auth-store"
import { useStepUp } from "@/stores/step-up-store"

const IDLE_MIN = Number(process.env.NEXT_PUBLIC_IDLE_TIMEOUT_MINUTES || 15)
const WARN_SECONDS = 60
const CHANNEL = "kmp-admin-session"
const STORAGE_KEY = "kmp-admin-activity"

type Msg = { type: "activity"; at: number } | { type: "signout" } | { type: "extend"; at: number }

/** Cross-tab bus: BroadcastChannel where available, localStorage events as a fallback. */
function createBus(onMessage: (m: Msg) => void) {
  if (typeof BroadcastChannel !== "undefined") {
    const ch = new BroadcastChannel(CHANNEL)
    ch.onmessage = (e: MessageEvent<Msg>) => onMessage(e.data)
    return { post: (m: Msg) => ch.postMessage(m), close: () => ch.close() }
  }
  const onStorage = (e: StorageEvent) => {
    if (e.key !== STORAGE_KEY || !e.newValue) return
    try { onMessage(JSON.parse(e.newValue) as Msg) } catch { /* ignore malformed */ }
  }
  window.addEventListener("storage", onStorage)
  return {
    post: (m: Msg) => { try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...m, nonce: Math.random() })) } catch { /* storage blocked */ } },
    close: () => window.removeEventListener("storage", onStorage),
  }
}

/**
 * Signs the admin out after inactivity, with a one-minute warning.
 * Activity in any admin tab keeps all tabs alive; signing out (manually or by timeout) signs out every tab.
 */
export function IdleGuard() {
  const router = useRouter()
  const qc = useQueryClient()
  const clear = useAuthStore((s) => s.clear)
  const last = useRef(Date.now())
  const lastBroadcast = useRef(0)
  const warnRef = useRef(false)
  const signingOut = useRef(false)
  const bus = useRef<ReturnType<typeof createBus> | null>(null)
  const [warn, setWarn] = useState(false)
  const [left, setLeft] = useState(WARN_SECONDS)

  const setWarnBoth = (v: boolean) => { warnRef.current = v; setWarn(v) }

  const localSignOut = useCallback(() => {
    if (signingOut.current) return
    signingOut.current = true
    disconnectSocket()
    useStepUp.getState().clear()
    clear()
    qc.clear()
    router.replace("/login?reason=idle")
  }, [clear, qc, router])

  const signOut = useCallback(async () => {
    bus.current?.post({ type: "signout" })
    try { await authApi.logout() } catch { /* session may already be gone */ }
    localSignOut()
  }, [localSignOut])

  useEffect(() => {
    bus.current = createBus((m) => {
      if (m.type === "signout") localSignOut()
      else if (m.at > last.current) {
        last.current = m.at
        if (m.type === "extend" || warnRef.current) setWarnBoth(false)
      }
    })
    return () => bus.current?.close()
  }, [localSignOut])

  useEffect(() => {
    const bump = () => {
      if (warnRef.current) return // only an explicit "Stay signed in" extends once the warning shows
      const now = Date.now()
      last.current = now
      // Throttle cross-tab broadcasts to once every 5 seconds.
      if (now - lastBroadcast.current > 5000) { lastBroadcast.current = now; bus.current?.post({ type: "activity", at: now }) }
    }
    const events = ["mousemove", "keydown", "mousedown", "touchstart", "scroll", "visibilitychange"] as const
    events.forEach((e) => window.addEventListener(e, bump, { passive: true }))
    const t = setInterval(() => {
      const idle = (Date.now() - last.current) / 1000
      const limit = IDLE_MIN * 60
      if (idle >= limit) void signOut()
      else if (idle >= limit - WARN_SECONDS) { if (!warnRef.current) setWarnBoth(true); setLeft(Math.ceil(limit - idle)) }
      else if (warnRef.current) setWarnBoth(false)
    }, 1000)
    return () => { events.forEach((e) => window.removeEventListener(e, bump)); clearInterval(t) }
  }, [signOut])

  const stay = async () => {
    const token = await refreshAccessToken()
    if (!token) return void signOut()
    const now = Date.now()
    last.current = now
    bus.current?.post({ type: "extend", at: now })
    setWarnBoth(false)
  }

  return (
    <Dialog open={warn} onOpenChange={() => undefined}>
      <DialogContent showCloseButton={false} onEscapeKeyDown={(e) => e.preventDefault()} onPointerDownOutside={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>Session about to expire</DialogTitle>
          <DialogDescription aria-live="polite">You&apos;ll be signed out in {left} seconds due to inactivity.</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => void signOut()}>Sign out now</Button>
          <Button onClick={() => void stay()} autoFocus>Stay signed in</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
