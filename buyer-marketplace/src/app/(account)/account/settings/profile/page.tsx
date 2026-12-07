"use client"

import { useState } from "react"
import Link from "next/link"
import { z } from "zod"
import { BadgeCheck, Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Form, FormItem, FormLabel } from "@/components/ui/form"
import { FormSection } from "@/components/form/form-section"
import { TextField } from "@/components/form/fields"
import { FileUpload } from "@/components/common/file-upload"
import { StatusBadge } from "@/components/common/status-badge"
import { useZodForm } from "@/hooks/use-zod-form"
import { api } from "@/lib/api/client"
import { useApiMutation } from "@/lib/api/resource"
import { ROLE_LABELS } from "@/lib/permissions"
import { phoneSchema } from "@/lib/validators"
import { useAuthStore } from "@/stores/auth-store"
import type { FileRef, User } from "@/types/domain"

const schema = z.object({ name: z.string().min(2, "Required"), phone: phoneSchema })

export default function AccountPage() {
  const { user, organization, setSession } = useAuthStore()
  const [avatar, setAvatar] = useState<FileRef[]>([])
  const form = useZodForm(schema, { name: user?.name ?? "", phone: user?.phone ?? "" })
  const save = useApiMutation((b: { name: string; phone: string; avatarFileId?: string }) => api.patch<User>("/me", b), {
    success: "Profile updated",
    onSuccess: (u) => organization && setSession({ user: u, organization }),
  })
  if (!user) return null

  return (
    <>
      <FormSection title="My profile">
        <Form {...form}>
          <form noValidate className="space-y-4" onSubmit={form.handleSubmit((v) => save.mutate({ ...v, avatarFileId: avatar[0]?.id }))}>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <TextField control={form.control} name="name" label="Full name" required autoComplete="name" />
              <TextField control={form.control} name="phone" label="Mobile number" required autoComplete="tel" description={user.phoneVerified ? undefined : "Changing your number requires re-verification."} />
            </div>
            <FormItem><FormLabel>Profile photo</FormLabel><FileUpload purpose="logo" multiple={false} accept="image/*" maxSizeMb={2} value={avatar} onChange={setAvatar} /></FormItem>
            <div className="flex justify-end"><Button type="submit" disabled={save.isPending}>{save.isPending && <Loader2 className="animate-spin" />} Save</Button></div>
          </form>
        </Form>
      </FormSection>
      <FormSection title="Account">
        <dl className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-2">
          <div><dt className="text-muted-foreground">Email</dt><dd className="flex items-center gap-2 font-medium">{user.email} {user.emailVerified ? <BadgeCheck className="size-4 text-emerald-600" aria-label="Verified" /> : <Link href="/verify-email" className="text-xs text-primary hover:underline">Verify</Link>}</dd></div>
          <div><dt className="text-muted-foreground">Phone</dt><dd className="flex items-center gap-2 font-medium">{user.phone ?? "—"} {user.phoneVerified ? <BadgeCheck className="size-4 text-emerald-600" aria-label="Verified" /> : <Link href="/verify-phone" className="text-xs text-primary hover:underline">Verify</Link>}</dd></div>
          <div><dt className="text-muted-foreground">Role</dt><dd className="font-medium">{ROLE_LABELS[user.role]}</dd></div>
          <div><dt className="text-muted-foreground">Two-factor</dt><dd>{user.twoFactorEnabled ? <StatusBadge tone="success" label="Enabled" /> : <Link href="/account/settings/security" className="text-primary hover:underline">Enable 2FA</Link>}</dd></div>
        </dl>
      </FormSection>
    </>
  )
}
