"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { z } from "zod"
import { ArrowLeft, KeyRound, Loader2, Mail, MailCheck, ShieldCheck } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Form } from "@/components/ui/form"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { CheckboxField, TextField } from "@/components/form/fields"
import { useZodForm } from "@/hooks/use-zod-form"
import { errorMessage } from "@/lib/api/errors"
import { safeNextPath } from "@/lib/safe-url"
import { cn } from "@/lib/utils"
import { emailSchema } from "@/lib/validators"
import { useAuthStore } from "@/stores/auth-store"
import { authApi, type SessionPayload } from "./api"
import { GoogleButton, OrDivider, googleErrorMessage } from "./google-button"
import { OtpInput } from "./otp-input"

const schema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Password is required"),
  rememberDevice: z.boolean().optional(),
})

type Mode = "code" | "password"

function Header({ icon: Icon, title, children }: { icon: React.ComponentType<{ className?: string }>; title: string; children?: React.ReactNode }) {
  return (
    <div className="space-y-3 text-center">
      <span className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-brand-50 text-highlight ring-1 ring-brand-100 dark:bg-accent dark:ring-border"><Icon className="size-5" /></span>
      <h1 className="text-2xl font-semibold tracking-tight text-foreground">{title}</h1>
      {children && <div className="text-sm text-muted-foreground">{children}</div>}
    </div>
  )
}

function Alert({ children }: { children: React.ReactNode }) {
  return <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-destructive ring-1 ring-red-100 dark:bg-red-500/10 dark:ring-red-500/20">{children}</p>
}

export function LoginForm() {
  const router = useRouter()
  const sp = useSearchParams()
  const next = safeNextPath(sp.get("next"), "/dashboard")
  const { status, setSession } = useAuthStore()
  const [mode, setMode] = useState<Mode>("code")
  const [error, setError] = useState<string | null>(() => googleErrorMessage(sp.get("error")))
  // After Google or email-code sign-in, accounts with an authenticator app finish here.
  const mfaParam = sp.get("mfa")
  const [challenge, setChallenge] = useState<{ id: string; method: "totp" | "sms" } | null>(() => (mfaParam && /^[A-Za-z0-9_-]{10,64}$/.test(mfaParam) ? { id: mfaParam, method: "totp" } : null))
  const [mfaCode, setMfaCode] = useState("")
  const [useRecovery, setUseRecovery] = useState(false)
  const [busy, setBusy] = useState(false)
  // Email-code flow
  const [email, setEmail] = useState("")
  const [sentTo, setSentTo] = useState<string | null>(null)
  const [otp, setOtp] = useState("")
  const [cooldown, setCooldown] = useState(0)
  const form = useZodForm(schema, { email: "", password: "", rememberDevice: false })

  useEffect(() => { if (status === "authenticated") router.replace(next) }, [status, next, router])
  useEffect(() => {
    if (cooldown <= 0) return
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000)
    return () => clearTimeout(t)
  }, [cooldown])

  function finish(s: SessionPayload | { twoFactorRequired: true; challengeId: string; method: "totp" | "sms" }) {
    if ("twoFactorRequired" in s) { setChallenge({ id: s.challengeId, method: s.method }); return }
    setSession(s)
    router.replace(next)
  }

  async function sendCode(e?: React.FormEvent) {
    e?.preventDefault()
    const parsed = emailSchema.safeParse(email.trim())
    if (!parsed.success) { setError("Enter a valid email address"); return }
    setBusy(true); setError(null)
    try {
      await authApi.sendEmailCode({ email: parsed.data, purpose: "login" })
      setSentTo(parsed.data); setOtp(""); setCooldown(60)
    } catch (err) { setError(errorMessage(err)) } finally { setBusy(false) }
  }

  async function verifyCode(code = otp) {
    if (!sentTo || code.length !== 6) return
    setBusy(true); setError(null)
    try { finish(await authApi.verifyEmailCode({ email: sentTo, code, purpose: "login" })) }
    catch (err) { setError(errorMessage(err)); setOtp("") }
    finally { setBusy(false) }
  }

  async function onPassword(values: z.output<typeof schema>) {
    setError(null)
    try { finish(await authApi.login(values)) } catch (e) { setError(errorMessage(e)) }
  }

  async function verifyMfa(e: React.FormEvent) {
    e.preventDefault()
    if (!challenge) return
    setBusy(true); setError(null)
    try { finish(await authApi.verifyTwoFactorLogin({ challengeId: challenge.id, code: mfaCode.trim(), recovery: useRecovery })) }
    catch (err) { setError(errorMessage(err)) }
    finally { setBusy(false) }
  }

  /* ---------- Authenticator step ---------- */
  if (challenge) {
    return (
      <div className="mx-auto w-full max-w-sm space-y-6">
        <Header icon={ShieldCheck} title="Two-factor verification">
          {useRecovery ? "Enter one of your recovery codes." : "Enter the 6-digit code from your authenticator app."}
        </Header>
        <form onSubmit={verifyMfa} className="space-y-4">
          {useRecovery ? (
            <div className="space-y-2">
              <Label htmlFor="recovery">Recovery code</Label>
              <Input id="recovery" autoFocus autoComplete="one-time-code" value={mfaCode} onChange={(e) => setMfaCode(e.target.value)} className="h-11 text-center font-mono tracking-widest" />
            </div>
          ) : (
            <OtpInput value={mfaCode} onChange={setMfaCode} autoFocus invalid={!!error} />
          )}
          {error && <Alert>{error}</Alert>}
          <Button type="submit" className="h-11 w-full" disabled={busy || mfaCode.trim().length < 6}>{busy && <Loader2 className="animate-spin" />} Verify and sign in</Button>
          <div className="flex justify-between text-sm">
            <button type="button" className="font-medium text-primary hover:underline" onClick={() => { setUseRecovery(!useRecovery); setMfaCode("") }}>{useRecovery ? "Use authenticator code" : "Use a recovery code"}</button>
            <button type="button" className="text-muted-foreground hover:text-foreground" onClick={() => { setChallenge(null); setMfaCode(""); setError(null) }}>Back</button>
          </div>
        </form>
      </div>
    )
  }

  /* ---------- Email code entry ---------- */
  if (sentTo) {
    return (
      <div className="mx-auto w-full max-w-sm space-y-6">
        <Header icon={MailCheck} title="Check your email">
          We sent a 6-digit code to <b className="text-foreground">{sentTo}</b>. It expires in 10 minutes and works once.
        </Header>
        <form onSubmit={(e) => { e.preventDefault(); void verifyCode() }} className="space-y-4">
          <OtpInput value={otp} onChange={setOtp} autoFocus invalid={!!error} disabled={busy} onComplete={(c) => void verifyCode(c)} />
          {error && <Alert>{error}</Alert>}
          <Button type="submit" className="h-11 w-full" disabled={busy || otp.length !== 6}>{busy && <Loader2 className="animate-spin" />} Verify and sign in</Button>
        </form>
        <div className="flex items-center justify-between text-sm">
          <button type="button" className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground" onClick={() => { setSentTo(null); setOtp(""); setError(null) }}><ArrowLeft className="size-4" /> Change email</button>
          <button type="button" disabled={cooldown > 0 || busy} className="font-medium text-primary hover:underline disabled:cursor-not-allowed disabled:text-muted-foreground disabled:no-underline" onClick={() => void sendCode()}>
            {cooldown > 0 ? `Resend in ${cooldown}s` : "Resend code"}
          </button>
        </div>
        <p className="text-center text-xs text-muted-foreground">Didn&apos;t get it? Check spam. Codes are only sent to registered accounts.</p>
      </div>
    )
  }

  /* ---------- Main sign-in ---------- */
  return (
    <div className="mx-auto w-full max-w-sm space-y-6">
      <div className="space-y-1.5">
        <p className="text-xs font-semibold uppercase tracking-wider text-highlight">Company portal</p>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-[1.7rem]">Welcome back</h1>
        <p className="text-sm text-muted-foreground">Sign in to manage your catalogue, orders and payouts.</p>
      </div>

      <GoogleButton next={next} />
      <OrDivider label="or with email" />

      <div role="tablist" aria-label="Sign-in method" className="grid grid-cols-2 gap-1 rounded-xl bg-muted p-1">
        {([["code", "Email code", Mail], ["password", "Password", KeyRound]] as const).map(([m, label, Icon]) => (
          <button key={m} type="button" role="tab" aria-selected={mode === m} onClick={() => { setMode(m); setError(null) }}
            className={cn("flex h-9 items-center justify-center gap-1.5 rounded-lg text-sm font-medium transition-colors", mode === m ? "bg-card text-foreground shadow-[var(--shadow-card)]" : "text-muted-foreground hover:text-foreground")}>
            <Icon className="size-4" /> {label}
          </button>
        ))}
      </div>

      {mode === "code" ? (
        <form onSubmit={sendCode} className="space-y-4" noValidate>
          <div className="space-y-2">
            <Label htmlFor="otp-email">Work email</Label>
            <Input id="otp-email" type="email" autoComplete="email" inputMode="email" placeholder="you@company.com" value={email} onChange={(e) => setEmail(e.target.value)} className="h-11" />
          </div>
          {error && <Alert>{error}</Alert>}
          <Button type="submit" className="h-11 w-full" disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : <Mail />} Email me a sign-in code</Button>
          <p className="text-center text-xs text-muted-foreground">No password needed. We&apos;ll send a one-time 6-digit code.</p>
        </form>
      ) : (
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onPassword)} className="space-y-4" noValidate>
            <TextField control={form.control} name="email" label="Work email" type="email" autoComplete="email" />
            <div className="space-y-2">
              <TextField control={form.control} name="password" label="Password" type="password" autoComplete="current-password" />
              <div className="text-right"><Link href="/forgot-password" className="text-sm font-medium text-primary hover:underline">Forgot password?</Link></div>
            </div>
            <CheckboxField control={form.control} name="rememberDevice" label="Keep me signed in on this device" />
            {error && <Alert>{error}</Alert>}
            <Button type="submit" className="h-11 w-full" disabled={form.formState.isSubmitting}>{form.formState.isSubmitting && <Loader2 className="animate-spin" />} Sign in</Button>
          </form>
        </Form>
      )}

      <p className="border-t border-border/70 pt-5 text-center text-sm text-muted-foreground">
        New to the marketplace? <Link href="/register" className="font-semibold text-primary hover:underline">Register your company</Link>
      </p>
    </div>
  )
}
