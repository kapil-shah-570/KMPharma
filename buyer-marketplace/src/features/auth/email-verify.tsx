"use client"

import { useEffect, useState } from "react"
import { BadgeCheck, Loader2, Mail } from "lucide-react"
import { Button } from "@/components/ui/button"
import { errorMessage } from "@/lib/api/errors"
import { emailSchema } from "@/lib/validators"
import { authApi } from "./api"
import { OtpInput } from "./otp-input"

/**
 * Sign-up email verification. The account can only be created after the emailed one-time code is confirmed;
 * the resulting token is bound to this exact email on the server.
 */
export function EmailVerify({ email, token, onVerified, onReset }: { email: string; token?: string; onVerified: (token: string, email: string) => void; onReset: () => void }) {
  const [sentTo, setSentTo] = useState<string | null>(null)
  const [code, setCode] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [cooldown, setCooldown] = useState(0)
  useEffect(() => { if (cooldown <= 0) return; const t = setTimeout(() => setCooldown((c) => c - 1), 1000); return () => clearTimeout(t) }, [cooldown])
  // Editing the email after sending invalidates the pending code on the client.
  useEffect(() => { if (sentTo && email.trim().toLowerCase() !== sentTo) { setSentTo(null); setCode("") } }, [email, sentTo])

  if (token) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-xl bg-emerald-50 px-3 py-2.5 text-sm text-emerald-800 ring-1 ring-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-300 dark:ring-emerald-500/25">
        <span className="flex items-center gap-2"><BadgeCheck className="size-4" /> Email verified</span>
        <button type="button" className="text-xs font-medium underline-offset-2 hover:underline" onClick={onReset}>Use a different email</button>
      </div>
    )
  }

  async function send() {
    const parsed = emailSchema.safeParse(email.trim())
    if (!parsed.success) { setError("Enter a valid email first"); return }
    setBusy(true); setError(null)
    try { await authApi.sendEmailCode({ email: parsed.data, purpose: "signup" }); setSentTo(parsed.data.toLowerCase()); setCode(""); setCooldown(60) }
    catch (e) { setError(errorMessage(e)) } finally { setBusy(false) }
  }
  async function verify(c = code) {
    if (!sentTo || c.length !== 6) return
    setBusy(true); setError(null)
    try { const r = await authApi.verifySignupEmail({ email: sentTo, code: c }); onVerified(r.emailToken, sentTo) }
    catch (e) { setError(errorMessage(e)); setCode("") } finally { setBusy(false) }
  }

  return (
    <div className="space-y-3 rounded-xl border border-dashed border-brand-300/70 bg-brand-50/50 p-4 dark:bg-accent/20">
      {!sentTo ? (
        <div className="space-y-2">
          <p className="text-sm text-foreground">Verify your email to continue. We&apos;ll send a 6-digit code.</p>
          <Button type="button" variant="outline" className="w-full" onClick={send} disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : <Mail />} Send verification code</Button>
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-foreground">Enter the code sent to <b>{sentTo}</b>.</p>
          <OtpInput value={code} onChange={setCode} autoFocus disabled={busy} invalid={!!error} onComplete={(c) => void verify(c)} />
          <div className="flex items-center justify-between text-sm">
            <Button type="button" size="sm" onClick={() => void verify()} disabled={busy || code.length !== 6}>{busy && <Loader2 className="animate-spin" />} Verify email</Button>
            <button type="button" disabled={cooldown > 0 || busy} onClick={send} className="font-medium text-primary hover:underline disabled:text-muted-foreground disabled:no-underline">{cooldown > 0 ? `Resend in ${cooldown}s` : "Resend code"}</button>
          </div>
        </div>
      )}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </div>
  )
}
