"use client"

import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { Loader2, Smartphone } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { SessionGate } from "@/features/auth/session-gate"
import { authApi } from "@/features/auth/api"
import { errorMessage } from "@/lib/api/errors"
import { useAuthStore } from "@/stores/auth-store"

function VerifyPhone() {
  const { user, organization, setSession } = useAuthStore()
  const router = useRouter()
  const [code, setCode] = useState("")
  const [cooldown, setCooldown] = useState(0)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (cooldown <= 0) return
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000)
    return () => clearTimeout(t)
  }, [cooldown])

  async function send() {
    try {
      await authApi.sendPhoneCode()
      toast.success("Code sent")
      setCooldown(60)
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    try {
      await authApi.verifyPhone(code.trim())
      if (user && organization) setSession({ user: { ...user, phoneVerified: true }, organization })
      toast.success("Phone number verified")
      router.replace("/account/settings/profile")
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mx-auto max-w-sm space-y-6 text-center">
      <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-accent text-primary"><Smartphone /></div>
      <div className="space-y-2">
        <h1 className="text-2xl font-semibold">Verify your phone</h1>
        <p className="text-sm text-muted-foreground">We&apos;ll send a 6-digit code to {user?.phone ?? "your phone"}.</p>
      </div>
      <form onSubmit={verify} className="space-y-4 text-left">
        <div className="space-y-2">
          <Label htmlFor="code">Verification code</Label>
          <Input id="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} className="text-center text-lg tracking-[0.4em]" />
        </div>
        <Button type="submit" className="w-full" disabled={busy || code.length !== 6}>{busy && <Loader2 className="animate-spin" />} Verify</Button>
        <Button type="button" variant="outline" className="w-full" disabled={cooldown > 0} onClick={send}>
          {cooldown > 0 ? `Resend in ${cooldown}s` : "Send code"}
        </Button>
      </form>
    </div>
  )
}

export default function VerifyPhonePage() {
  return <SessionGate><VerifyPhone /></SessionGate>
}
