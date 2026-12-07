"use client"

import { useEffect, useRef, useState } from "react"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { useQuery } from "@tanstack/react-query"
import { Loader2, Unlink } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { FormSection } from "@/components/form/form-section"
import { StatusBadge } from "@/components/common/status-badge"
import { api } from "@/lib/api/client"
import { errorMessage } from "@/lib/api/errors"
import { useAuthStore } from "@/stores/auth-store"
import type { BuyerOrganization as Organization, User } from "@/types/domain"

const RESULT: Record<string, { ok: boolean; text: string }> = {
  linked: { ok: true, text: "Google account connected. You can now sign in with Google." },
  email_mismatch: { ok: false, text: "That Google account uses a different email. Choose the Google account with your KM Pharma email." },
  in_use: { ok: false, text: "That Google account is already connected to another KM Pharma account." },
  failed: { ok: false, text: "We couldn't connect your Google account. Please try again." },
}

function GoogleMark() {
  return (
    <svg viewBox="0 0 24 24" className="size-5" aria-hidden>
      <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.4h6.5a5.6 5.6 0 0 1-2.4 3.7v3h3.9c2.3-2.1 3.5-5.2 3.5-8.8z" />
      <path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.1 0-5.8-2.1-6.7-5H1.3v3.1A12 12 0 0 0 12 24z" />
      <path fill="#FBBC05" d="M5.3 14.3a7.2 7.2 0 0 1 0-4.6V6.6H1.3a12 12 0 0 0 0 10.8l4-3.1z" />
      <path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.3 6.6l4 3.1c.9-2.9 3.6-4.9 6.7-4.9z" />
    </svg>
  )
}

/** Settings → Security: connect or disconnect Google as a sign-in method. */
export function GoogleConnect() {
  const { user, organization, setSession } = useAuthStore()
  const sp = useSearchParams()
  const router = useRouter()
  const pathname = usePathname()
  const providers = useQuery({ queryKey: ["auth-providers"], queryFn: () => api.get<{ google: boolean }>("/auth/providers"), staleTime: 10 * 60_000 })
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState(false)
  const [pw, setPw] = useState("")
  const handled = useRef(false)

  const refreshMe = async () => {
    const me = await api.get<{ user: User; organization?: Organization }>("/auth/me")
    setSession({ user: me.user, organization: (me.organization ?? organization) as Organization })
  }

  // Returning from Google: show the outcome once, refresh the profile, and clean the URL.
  useEffect(() => {
    const result = sp.get("google")
    if (!result || handled.current) return
    handled.current = true
    const r = RESULT[result] ?? RESULT.failed
    if (r.ok) toast.success(r.text)
    else toast.error(r.text)
    void refreshMe().catch(() => undefined)
    router.replace(pathname)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sp])

  async function connect() {
    setBusy(true)
    try {
      const { url } = await api.post<{ url: string }>("/auth/google/link")
      if (!url.startsWith("https://accounts.google.com/")) throw new Error("Unexpected sign-in address")
      window.location.href = url
    } catch (e) {
      toast.error(errorMessage(e))
      setBusy(false)
    }
  }

  async function disconnect() {
    setBusy(true)
    try {
      await api.post("/auth/google/unlink", { password: pw })
      await refreshMe()
      toast.success("Google account disconnected")
      setOpen(false)
      setPw("")
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  const linked = !!user?.googleLinked
  return (
    <FormSection title="Sign-in methods" description="Sign in with your password, an email code, or your Google account.">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4">
        <div className="flex items-center gap-3">
          <GoogleMark />
          <div>
            <p className="font-medium">Google</p>
            <p className="text-sm text-muted-foreground">{linked ? `Connected to ${user?.email}` : "Use your Google account with the same email to sign in."}</p>
          </div>
        </div>
        {linked ? (
          <div className="flex items-center gap-2">
            <StatusBadge tone="success" label="Connected" />
            <Dialog open={open} onOpenChange={setOpen}>
              <DialogTrigger asChild><Button variant="outline" size="sm"><Unlink /> Disconnect</Button></DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Disconnect Google?</DialogTitle>
                  <DialogDescription>You will sign in with your password or an email code. If you created your account with Google and never set a password, use &quot;Forgot password&quot; on the sign-in page first.</DialogDescription>
                </DialogHeader>
                <div className="space-y-2"><Label htmlFor="g-pw">Current password</Label><Input id="g-pw" type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} /></div>
                <DialogFooter>
                  <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
                  <Button variant="destructive" disabled={busy || !pw} onClick={disconnect}>{busy && <Loader2 className="animate-spin" />} Disconnect</Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          </div>
        ) : providers.data?.google === false ? (
          <p className="text-sm text-muted-foreground">Not available on this server yet.</p>
        ) : (
          <Button variant="outline" disabled={busy || providers.isPending} onClick={connect}>{busy ? <Loader2 className="animate-spin" /> : <GoogleMark />} Connect Google</Button>
        )}
      </div>
    </FormSection>
  )
}
