"use client"

import { Suspense, useEffect, useRef, useState } from "react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { CheckCircle2, Loader2, MailWarning, XCircle } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { authApi } from "@/features/auth/api"
import { errorMessage } from "@/lib/api/errors"
import { useAuthStore } from "@/stores/auth-store"

function VerifyEmail() {
  const token = useSearchParams().get("token")
  const { status, user, setSession, organization } = useAuthStore()
  const [state, setState] = useState<"idle" | "verifying" | "done" | "error">(token ? "verifying" : "idle")
  const [error, setError] = useState("")
  const [resending, setResending] = useState(false)
  const ran = useRef(false)

  useEffect(() => {
    if (!token || ran.current) return
    ran.current = true
    authApi
      .verifyEmail(token)
      .then(() => {
        setState("done")
        if (user && organization) setSession({ user: { ...user, emailVerified: true }, organization })
      })
      .catch((e) => {
        setError(errorMessage(e))
        setState("error")
      })
  }, [token, user, organization, setSession])

  async function resend() {
    setResending(true)
    try {
      await authApi.resendEmailVerification()
      toast.success("Verification email sent")
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setResending(false)
    }
  }

  return (
    <div className="mx-auto max-w-sm space-y-4 text-center">
      {state === "verifying" && <><Loader2 className="mx-auto size-10 animate-spin text-primary" /><h1 className="text-2xl font-semibold">Verifying your email…</h1></>}
      {state === "done" && (
        <>
          <CheckCircle2 className="mx-auto size-10 text-emerald-600" />
          <h1 className="text-2xl font-semibold">Email verified</h1>
          <Button asChild className="w-full"><Link href={status === "authenticated" ? "/dashboard" : "/login"}>Continue</Link></Button>
        </>
      )}
      {(state === "error" || state === "idle") && (
        <>
          {state === "error" ? <XCircle className="mx-auto size-10 text-destructive" /> : <MailWarning className="mx-auto size-10 text-amber-600" />}
          <h1 className="text-2xl font-semibold">{state === "error" ? "Verification failed" : "Verify your email"}</h1>
          <p className="text-sm text-muted-foreground">
            {state === "error" ? error : `We sent a verification link to ${user?.email ?? "your email"}. Click it to verify your address.`}
          </p>
          {status === "authenticated" ? (
            <Button onClick={resend} disabled={resending} className="w-full">{resending && <Loader2 className="animate-spin" />} Resend verification email</Button>
          ) : (
            <Button asChild className="w-full"><Link href="/login?next=/verify-email">Sign in to resend</Link></Button>
          )}
        </>
      )}
    </div>
  )
}

export default function VerifyEmailPage() {
  return <Suspense><VerifyEmail /></Suspense>
}
