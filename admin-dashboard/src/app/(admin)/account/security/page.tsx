"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { z } from "zod"
import { Copy, Loader2, LogOut, Monitor } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Form } from "@/components/ui/form"
import { Skeleton } from "@/components/ui/skeleton"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { ConfirmDialog } from "@/components/common/confirm-dialog"
import { ErrorState } from "@/components/common/states"
import { FormSection } from "@/components/form/form-section"
import { TextField } from "@/components/form/fields"
import { DataTable } from "@/components/data-table/data-table"
import { authApi } from "@/features/auth/api"
import { useZodForm } from "@/hooks/use-zod-form"
import { useApiMutation } from "@/lib/api/resource"
import { ago, dateTime } from "@/lib/format"
import { passwordSchema } from "@/lib/validators"
import { useAuthStore } from "@/stores/auth-store"
import { useStepUp } from "@/stores/step-up-store"

const pw = z.object({ currentPassword: z.string().min(1), newPassword: passwordSchema, confirm: z.string() }).refine((v) => v.newPassword === v.confirm, { path: ["confirm"], message: "Passwords do not match" })

export default function SecurityPage() {
  const form = useZodForm(pw, { currentPassword: "", newPassword: "", confirm: "" })
  const change = useApiMutation((b: { currentPassword: string; newPassword: string }) => authApi.changePassword(b), { success: "Password changed. Other sessions were revoked.", invalidate: ["sessions"], onSuccess: () => form.reset() })
  const sessions = useQuery({ queryKey: ["sessions"], queryFn: authApi.sessions })
  const history = useQuery({ queryKey: ["my-logins"], queryFn: () => authApi.loginHistory({ limit: 20 }) })
  const revoke = useApiMutation((id: string) => authApi.revokeSession(id), { success: "Session revoked", invalidate: ["sessions"] })
  const [codes, setCodes] = useState<string[] | null>(null)
  const regen = useApiMutation(() => authApi.regenerateRecoveryCodes(), { onSuccess: (r) => setCodes(r.recoveryCodes) })
  const clear = useAuthStore((s) => s.clear)
  const qc = useQueryClient()
  const router = useRouter()

  return (
    <div className="space-y-6">
      <PageHeader title="Security & sessions" className="mb-0" />
      <FormSection title="Change password">
        <Form {...form}>
          <form noValidate className="grid grid-cols-1 gap-4 sm:grid-cols-3" onSubmit={form.handleSubmit(({ currentPassword, newPassword }) => change.mutate({ currentPassword, newPassword }))}>
            <TextField control={form.control} name="currentPassword" label="Current password" type="password" autoComplete="current-password" />
            <TextField control={form.control} name="newPassword" label="New password" type="password" autoComplete="new-password" />
            <TextField control={form.control} name="confirm" label="Confirm" type="password" autoComplete="new-password" />
            <div><Button type="submit" disabled={change.isPending}>{change.isPending && <Loader2 className="animate-spin" />} Update password</Button></div>
          </form>
        </Form>
      </FormSection>
      <FormSection title="Two-factor recovery codes" description="Two-factor authentication is mandatory for administrators and cannot be disabled here.">
        <Button variant="outline" disabled={regen.isPending} onClick={() => regen.mutate(undefined)}>{regen.isPending && <Loader2 className="animate-spin" />} Regenerate recovery codes</Button>
        {codes && <div className="mt-3 space-y-2"><div className="grid grid-cols-2 gap-1 rounded-md bg-muted p-3 font-mono text-sm sm:grid-cols-4">{codes.map((c) => <span key={c}>{c}</span>)}</div><Button size="sm" variant="ghost" onClick={() => { navigator.clipboard.writeText(codes.join("\n")); toast.success("Copied") }}><Copy /> Copy</Button></div>}
      </FormSection>
      <FormSection title="Active sessions">
        {sessions.isLoading && <Skeleton className="h-24" />}
        {sessions.error && <ErrorState error={sessions.error} onRetry={() => sessions.refetch()} />}
        <ul className="divide-y">{sessions.data?.map((s) => (
          <li key={s.id} className="flex items-center gap-3 py-3">
            <Monitor className="size-5 text-muted-foreground" />
            <div className="flex-1 text-sm"><p className="font-medium">{s.device} {s.current && <StatusBadge tone="success" label="This device" className="ml-1" />}</p><p className="text-xs text-muted-foreground">{s.ip}{s.location ? ` · ${s.location}` : ""} · active {ago(s.lastActiveAt)} · since {dateTime(s.createdAt)}</p></div>
            {!s.current && <Button size="sm" variant="ghost" onClick={() => revoke.mutate(s.id)}>Revoke</Button>}
          </li>
        ))}</ul>
        <ConfirmDialog title="Sign out everywhere?" destructive confirmLabel="Sign out all" onConfirm={async () => { await authApi.logoutAll(); useStepUp.getState().clear(); clear(); qc.clear(); router.replace("/login") }} trigger={<Button variant="outline" className="mt-3"><LogOut /> Sign out all sessions</Button>} />
      </FormSection>
      <FormSection title="My recent sign-ins">
        <DataTable query={history} columns={[
          { key: "d", header: "When", cell: (l) => dateTime(l.createdAt) },
          { key: "r", header: "Result", cell: (l) => (l.success ? <StatusBadge tone="success" label="Success" /> : <StatusBadge tone="danger" label={l.reason ?? "Failed"} />) },
          { key: "ip", header: "IP / location", cell: (l) => `${l.ip}${l.location ? ` · ${l.location}` : ""}` },
          { key: "ua", header: "Device", hideOnMobile: true, cell: (l) => <span className="line-clamp-1 max-w-72 text-xs">{l.userAgent}</span> },
        ]} empty={{ title: "No sign-ins" }} />
      </FormSection>
    </div>
  )
}
