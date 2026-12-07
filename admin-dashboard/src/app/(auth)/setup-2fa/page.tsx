"use client"

import { safeNextPath } from "@/lib/safe-url"
import { Suspense, useEffect, useRef, useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { Copy, Loader2 } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Skeleton } from "@/components/ui/skeleton"
import { authApi } from "@/features/auth/api"
import { errorMessage } from "@/lib/api/errors"
import { useAuthStore } from "@/stores/auth-store"

/** Mandatory MFA enrolment for administrators (first login or invitation). */
function Setup() {
  const sp = useSearchParams()
  const router = useRouter()
  const token = sp.get("token")
  const next = safeNextPath(sp.get("next"), "/dashboard")
  const setSession = useAuthStore((s) => s.setSession)
  const [qr, setQr] = useState<{ qrCodeDataUrl: string; secret: string } | null>(null)
  const [code, setCode] = useState("")
  const [codes, setCodes] = useState<string[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const ran = useRef(false)

  useEffect(() => {
    if (!token || ran.current) return
    ran.current = true
    authApi.enrolStart(token).then(setQr).catch((e) => setError(errorMessage(e)))
  }, [token])

  if (!token) return <p className="text-sm text-destructive">This enrolment link is invalid. Sign in again.</p>
  if (codes)
    return (
      <div className="space-y-4">
        <h1 className="text-xl font-semibold">Save your recovery codes</h1>
        <p className="text-sm text-muted-foreground">Store these offline. Each can be used once if you lose your device.</p>
        <div className="grid grid-cols-2 gap-1 rounded-md bg-muted p-3 font-mono text-sm">{codes.map((c) => <span key={c}>{c}</span>)}</div>
        <Button variant="outline" className="w-full" onClick={() => { navigator.clipboard.writeText(codes.join("\n")); toast.success("Copied") }}><Copy /> Copy</Button>
        <Button className="w-full" onClick={() => router.replace(next)}>I&apos;ve saved them — continue</Button>
      </div>
    )

  return (
    <div className="space-y-5">
      <div><h1 className="text-xl font-semibold">Set up two-factor authentication</h1><p className="text-sm text-muted-foreground">Required for all administrators.</p></div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {!qr && !error && <Skeleton className="mx-auto size-48" />}
      {qr && (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img loading="lazy" decoding="async" src={qr.qrCodeDataUrl} alt="Scan with your authenticator app" className="mx-auto size-48 rounded border bg-white p-2" />
          <p className="text-center text-xs text-muted-foreground">Or enter key <code className="rounded bg-muted px-1 font-mono">{qr.secret}</code></p>
          <form className="space-y-3" onSubmit={async (e) => {
            e.preventDefault(); setBusy(true); setError(null)
            try { const r = await authApi.enrolComplete({ enrolmentToken: token, code }); setSession(r); setCodes(r.recoveryCodes) } catch (err) { setError(errorMessage(err)) } finally { setBusy(false) }
          }}>
            <Label htmlFor="c">Verification code</Label>
            <Input id="c" inputMode="numeric" maxLength={6} autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} className="text-center text-lg tracking-[0.4em]" />
            <Button type="submit" className="w-full" disabled={busy || code.length !== 6}>{busy && <Loader2 className="animate-spin" />} Enable and continue</Button>
          </form>
        </>
      )}
    </div>
  )
}

export default function Setup2faPage() { return <Suspense><Setup /></Suspense> }
