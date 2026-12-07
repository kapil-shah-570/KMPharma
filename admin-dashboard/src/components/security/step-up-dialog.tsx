"use client"

import { useEffect, useState } from "react"
import { Loader2, ShieldCheck } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { authApi } from "@/features/auth/api"
import { errorMessage } from "@/lib/api/errors"
import { useStepUp } from "@/stores/step-up-store"

/** Global dialog driven by the API client when the backend requires fresh MFA. */
export function StepUpDialog() {
  const { open, action, complete, cancel } = useStepUp()
  const [code, setCode] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => { if (open) { setCode(""); setError(null) } }, [open])

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const r = await authApi.stepUp(code.trim(), action)
      complete(r.stepUpToken, r.expiresAt)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && cancel()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <div className="mb-2 flex size-10 items-center justify-center rounded-full bg-accent text-primary"><ShieldCheck /></div>
          <DialogTitle>Confirm it&apos;s you</DialogTitle>
          <DialogDescription>This is a sensitive action. Enter the 6-digit code from your authenticator app to continue. Verification stays valid for a few minutes.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-3">
          <Label htmlFor="stepup" className="sr-only">Authenticator code</Label>
          <Input id="stepup" autoFocus inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} className="text-center text-lg tracking-[0.4em]" />
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={cancel}>Cancel</Button>
            <Button type="submit" disabled={busy || code.length !== 6}>{busy && <Loader2 className="animate-spin" />} Verify</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
