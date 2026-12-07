"use client"

import { Suspense, useState } from "react"
import { useRouter } from "next/navigation"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { z } from "zod"
import { Copy, Loader2, LogOut, Monitor, ShieldCheck, ShieldOff } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Form } from "@/components/ui/form"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Skeleton } from "@/components/ui/skeleton"
import { FormSection } from "@/components/form/form-section"
import { TextField } from "@/components/form/fields"
import { ConfirmDialog } from "@/components/common/confirm-dialog"
import { ErrorState } from "@/components/common/states"
import { StatusBadge } from "@/components/common/status-badge"
import { authApi } from "@/features/auth/api"
import { GoogleConnect } from "@/features/auth/google-connect"
import { useZodForm } from "@/hooks/use-zod-form"
import { errorMessage } from "@/lib/api/errors"
import { useApiMutation } from "@/lib/api/resource"
import { ago } from "@/lib/format"
import { passwordSchema } from "@/lib/validators"
import { useAuthStore } from "@/stores/auth-store"

const pwSchema = z
  .object({ currentPassword: z.string().min(1, "Required"), newPassword: passwordSchema, confirm: z.string() })
  .refine((v) => v.newPassword === v.confirm, { path: ["confirm"], message: "Passwords do not match" })
  .refine((v) => v.newPassword !== v.currentPassword, { path: ["newPassword"], message: "Must differ from current password" })

function ChangePassword() {
  const form = useZodForm(pwSchema, { currentPassword: "", newPassword: "", confirm: "" })
  const change = useApiMutation((b: { currentPassword: string; newPassword: string }) => authApi.changePassword(b), { success: "Password changed. Other sessions were signed out.", invalidate: ["sessions"], onSuccess: () => form.reset() })
  return (
    <FormSection title="Password">
      <Form {...form}>
        <form noValidate className="grid grid-cols-1 gap-4 sm:grid-cols-3" onSubmit={form.handleSubmit(({ currentPassword, newPassword }) => change.mutate({ currentPassword, newPassword }))}>
          <TextField control={form.control} name="currentPassword" label="Current password" type="password" autoComplete="current-password" />
          <TextField control={form.control} name="newPassword" label="New password" type="password" autoComplete="new-password" />
          <TextField control={form.control} name="confirm" label="Confirm new password" type="password" autoComplete="new-password" />
          <div className="sm:col-span-3"><Button type="submit" disabled={change.isPending}>{change.isPending && <Loader2 className="animate-spin" />} Update password</Button></div>
        </form>
      </Form>
    </FormSection>
  )
}

function TwoFactor() {
  const { user, organization, setSession } = useAuthStore()
  const [setup, setSetup] = useState<{ qrCodeDataUrl: string; secret: string } | null>(null)
  const [code, setCode] = useState("")
  const [codes, setCodes] = useState<string[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [disableOpen, setDisableOpen] = useState(false)
  const [pw, setPw] = useState("")
  const markUser = (enabled: boolean) => user && organization && setSession({ user: { ...user, twoFactorEnabled: enabled }, organization })

  async function start() {
    setBusy(true)
    try { setSetup(await authApi.setupTwoFactor()) } catch (e) { toast.error(errorMessage(e)) } finally { setBusy(false) }
  }
  async function enable() {
    setBusy(true)
    try {
      const r = await authApi.enableTwoFactor(code.trim())
      setCodes(r.recoveryCodes)
      setSetup(null)
      setCode("")
      markUser(true)
      toast.success("Two-factor authentication enabled")
    } catch (e) { toast.error(errorMessage(e)) } finally { setBusy(false) }
  }
  async function disable() {
    setBusy(true)
    try {
      await authApi.disableTwoFactor({ code: code.trim(), password: pw })
      markUser(false)
      setDisableOpen(false)
      setCode(""); setPw("")
      toast.success("Two-factor authentication disabled")
    } catch (e) { toast.error(errorMessage(e)) } finally { setBusy(false) }
  }

  return (
    <FormSection title="Two-factor authentication" description="Require a code from an authenticator app at sign-in. Strongly recommended for owners and finance roles.">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          {user?.twoFactorEnabled ? <StatusBadge tone="success" label="Enabled" /> : <StatusBadge tone="warning" label="Disabled" />}
          {!user?.twoFactorEnabled && !setup && <Button onClick={start} disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : <ShieldCheck />} Set up 2FA</Button>}
          {user?.twoFactorEnabled && (
            <Dialog open={disableOpen} onOpenChange={setDisableOpen}>
              <DialogTrigger asChild><Button variant="outline"><ShieldOff /> Disable</Button></DialogTrigger>
              <DialogContent>
                <DialogHeader><DialogTitle>Disable two-factor authentication</DialogTitle><DialogDescription>Confirm with your password and a current authenticator code.</DialogDescription></DialogHeader>
                <div className="space-y-3">
                  <div className="space-y-2"><Label htmlFor="dpw">Password</Label><Input id="dpw" type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} /></div>
                  <div className="space-y-2"><Label htmlFor="dcode">Authenticator code</Label><Input id="dcode" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} /></div>
                </div>
                <DialogFooter><Button variant="outline" onClick={() => setDisableOpen(false)}>Cancel</Button><Button variant="destructive" disabled={busy || !pw || code.length < 6} onClick={disable}>{busy && <Loader2 className="animate-spin" />} Disable</Button></DialogFooter>
              </DialogContent>
            </Dialog>
          )}
        </div>
        {setup && (
          <div className="grid grid-cols-1 gap-4 rounded-lg border p-4 sm:grid-cols-[180px_1fr]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img loading="lazy" decoding="async" src={setup.qrCodeDataUrl} alt="Scan with your authenticator app" className="size-44 rounded border bg-white p-2" />
            <div className="space-y-3">
              <p className="text-sm">Scan the QR code with Google Authenticator, Microsoft Authenticator or 1Password, then enter the 6-digit code.</p>
              <p className="text-xs text-muted-foreground">Can&apos;t scan? Enter this key: <code className="rounded bg-muted px-1 py-0.5 font-mono">{setup.secret}</code></p>
              <div className="flex max-w-xs gap-2">
                <Input aria-label="Verification code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} />
                <Button onClick={enable} disabled={busy || code.length !== 6}>{busy && <Loader2 className="animate-spin" />} Verify</Button>
              </div>
            </div>
          </div>
        )}
        {codes && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-4">
            <p className="text-sm font-medium text-amber-900">Save your recovery codes</p>
            <p className="mb-3 text-xs text-amber-900">Each code can be used once if you lose your device. They won&apos;t be shown again.</p>
            <div className="grid grid-cols-2 gap-1 font-mono text-sm sm:grid-cols-4">{codes.map((c) => <span key={c}>{c}</span>)}</div>
            <Button size="sm" variant="outline" className="mt-3" onClick={() => { navigator.clipboard.writeText(codes.join("\n")); toast.success("Copied") }}><Copy /> Copy codes</Button>
          </div>
        )}
      </div>
    </FormSection>
  )
}

function Sessions() {
  const q = useQuery({ queryKey: ["sessions"], queryFn: authApi.sessions })
  const qc = useQueryClient()
  const router = useRouter()
  const clear = useAuthStore((s) => s.clear)
  const revoke = useApiMutation((id: string) => authApi.revokeSession(id), { success: "Session signed out", invalidate: ["sessions"] })
  return (
    <FormSection title="Active sessions" description="Devices currently signed in to your account.">
      {q.isLoading && <Skeleton className="h-32" />}
      {q.error && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
      <ul className="divide-y">
        {q.data?.map((s) => (
          <li key={s.id} className="flex items-center gap-3 py-3">
            <Monitor className="size-5 text-muted-foreground" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{s.device} {s.current && <StatusBadge tone="success" label="This device" className="ml-1" />}</p>
              <p className="text-xs text-muted-foreground">{s.ip}{s.location ? ` · ${s.location}` : ""} · active {ago(s.lastActiveAt)}</p>
            </div>
            {!s.current && <Button size="sm" variant="ghost" onClick={() => revoke.mutate(s.id)}>Sign out</Button>}
          </li>
        ))}
      </ul>
      <ConfirmDialog
        title="Sign out everywhere?"
        description="All sessions, including this one, will be signed out."
        confirmLabel="Sign out all" destructive
        onConfirm={async () => { await authApi.logoutAll(); clear(); qc.clear(); router.replace("/login") }}
        trigger={<Button variant="outline" className="mt-3"><LogOut /> Sign out of all sessions</Button>}
      />
    </FormSection>
  )
}

export default function SecurityPage() {
  return (
    <>
      <ChangePassword />
      <Suspense><GoogleConnect /></Suspense>
      <TwoFactor />
      <Sessions />
    </>
  )
}
