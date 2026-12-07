"use client"

import { safeNextPath } from "@/lib/safe-url"
import { useEffect, useState } from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { z } from "zod"
import { Loader2, ShieldCheck } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Form } from "@/components/ui/form"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { TextField } from "@/components/form/fields"
import { useZodForm } from "@/hooks/use-zod-form"
import { errorMessage } from "@/lib/api/errors"
import { emailSchema } from "@/lib/validators"
import { useAuthStore } from "@/stores/auth-store"
import { authApi } from "./api"

const schema = z.object({ email: emailSchema, password: z.string().min(1, "Password is required") })
const REASONS: Record<string, string> = {
  expired: "Your session expired. Please sign in again.",
  idle: "You were signed out after a period of inactivity.",
  suspended: "Your administrator account is suspended. Contact a Super Admin.",
}
const safeNext = (n: string | null) => safeNextPath(n, "/dashboard")

export function LoginForm() {
  const router = useRouter()
  const sp = useSearchParams()
  const next = safeNext(sp.get("next"))
  const reason = sp.get("reason")
  const { status, setSession } = useAuthStore()
  const [error, setError] = useState<string | null>(null)
  const [challenge, setChallenge] = useState<string | null>(null)
  const [code, setCode] = useState("")
  const [recovery, setRecovery] = useState(false)
  const [busy, setBusy] = useState(false)
  const form = useZodForm(schema, { email: "", password: "" })

  useEffect(() => { if (status === "authenticated") router.replace(next) }, [status, next, router])

  async function onSubmit(v: z.output<typeof schema>) {
    setError(null)
    try {
      const r = await authApi.login(v)
      if ("enrolmentRequired" in r) router.push(`/setup-2fa?token=${encodeURIComponent(r.enrolmentToken)}&next=${encodeURIComponent(next)}`)
      else setChallenge(r.challengeId)
    } catch (e) {
      setError(errorMessage(e))
    }
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault()
    if (!challenge) return
    setBusy(true)
    setError(null)
    try {
      const s = await authApi.verifyTwoFactorLogin({ challengeId: challenge, code: code.trim(), recovery })
      setSession(s)
      router.replace(next)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  if (challenge)
    return (
      <form onSubmit={verify} className="space-y-5">
        <div className="space-y-2 text-center">
          <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-accent text-primary"><ShieldCheck /></div>
          <h1 className="text-xl font-semibold">Two-factor verification</h1>
          <p className="text-sm text-muted-foreground">{recovery ? "Enter a recovery code." : "Enter the code from your authenticator app."}</p>
        </div>
        <div className="space-y-2"><Label htmlFor="otp">{recovery ? "Recovery code" : "Code"}</Label><Input id="otp" autoFocus autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} className="text-center text-lg tracking-[0.4em]" /></div>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <Button type="submit" className="w-full" disabled={busy || code.trim().length < 6}>{busy && <Loader2 className="animate-spin" />} Verify</Button>
        <div className="flex justify-between text-sm">
          <button type="button" className="text-primary hover:underline" onClick={() => { setRecovery(!recovery); setCode("") }}>{recovery ? "Use authenticator" : "Use recovery code"}</button>
          <button type="button" className="text-muted-foreground hover:underline" onClick={() => setChallenge(null)}>Back</button>
        </div>
      </form>
    )

  return (
    <div className="space-y-5">
      <div><h1 className="text-xl font-semibold">Administrator sign in</h1><p className="text-sm text-muted-foreground">Two-factor authentication is required.</p></div>
      {reason && REASONS[reason] && <p role="status" className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">{REASONS[reason]}</p>}
      <Form {...form}>
        <form noValidate onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
          <TextField control={form.control} name="email" label="Email" type="email" autoComplete="username" />
          <TextField control={form.control} name="password" label="Password" type="password" autoComplete="current-password" />
          <div className="text-right"><Link href="/forgot-password" className="text-sm text-primary hover:underline">Forgot password?</Link></div>
          {error && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-destructive">{error}</p>}
          <Button type="submit" className="w-full" disabled={form.formState.isSubmitting}>{form.formState.isSubmitting && <Loader2 className="animate-spin" />} Continue</Button>
        </form>
      </Form>
    </div>
  )
}
