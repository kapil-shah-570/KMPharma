"use client"

import { Suspense, useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { z } from "zod"
import { Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Form } from "@/components/ui/form"
import { TextField } from "@/components/form/fields"
import { useZodForm } from "@/hooks/use-zod-form"
import { authApi } from "@/features/auth/api"
import { errorMessage } from "@/lib/api/errors"
import { passwordSchema } from "@/lib/validators"
import { useAuthStore } from "@/stores/auth-store"

const schema = z
  .object({ name: z.string().min(2, "Required"), phone: z.string().optional(), password: passwordSchema, confirm: z.string() })
  .refine((v) => v.password === v.confirm, { path: ["confirm"], message: "Passwords do not match" })

function AcceptInvite() {
  const token = useSearchParams().get("token")
  const router = useRouter()
  const setSession = useAuthStore((s) => s.setSession)
  const [error, setError] = useState<string | null>(null)
  const form = useZodForm(schema, { name: "", phone: "", password: "", confirm: "" })

  if (!token) return <p className="text-center text-sm text-destructive">This invitation link is invalid.</p>

  return (
    <div className="mx-auto max-w-sm space-y-6">
      <div className="space-y-2">
        <h1 className="text-2xl font-semibold">Join your organization</h1>
        <p className="text-sm text-muted-foreground">Set up your account to accept the invitation.</p>
      </div>
      <Form {...form}>
        <form
          noValidate
          className="space-y-4"
          onSubmit={form.handleSubmit(async ({ name, phone, password }) => {
            setError(null)
            try {
              setSession(await authApi.acceptInvite({ token, name, phone: phone || undefined, password }))
              router.replace("/account")
            } catch (e) {
              setError(errorMessage(e))
            }
          })}
        >
          <TextField control={form.control} name="name" label="Full name" autoComplete="name" required />
          <TextField control={form.control} name="phone" label="Mobile number" autoComplete="tel" />
          <TextField control={form.control} name="password" label="Password" type="password" autoComplete="new-password" required />
          <TextField control={form.control} name="confirm" label="Confirm password" type="password" autoComplete="new-password" required />
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <Button type="submit" className="w-full" disabled={form.formState.isSubmitting}>
            {form.formState.isSubmitting && <Loader2 className="animate-spin" />} Accept invitation
          </Button>
        </form>
      </Form>
    </div>
  )
}

export default function AcceptInvitePage() {
  return <Suspense><AcceptInvite /></Suspense>
}
