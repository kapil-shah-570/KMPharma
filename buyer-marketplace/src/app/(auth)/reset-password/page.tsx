"use client"

import { Suspense, useState } from "react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { z } from "zod"
import { CheckCircle2, Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Form } from "@/components/ui/form"
import { TextField } from "@/components/form/fields"
import { useZodForm } from "@/hooks/use-zod-form"
import { authApi } from "@/features/auth/api"
import { errorMessage } from "@/lib/api/errors"
import { passwordSchema } from "@/lib/validators"

const schema = z
  .object({ password: passwordSchema, confirm: z.string() })
  .refine((v) => v.password === v.confirm, { path: ["confirm"], message: "Passwords do not match" })

function ResetForm() {
  const token = useSearchParams().get("token")
  const [done, setDone] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const form = useZodForm(schema, { password: "", confirm: "" })

  if (!token)
    return (
      <div className="mx-auto max-w-sm space-y-4 text-center">
        <h1 className="text-2xl font-semibold">Invalid reset link</h1>
        <p className="text-sm text-muted-foreground">This link is missing its token. Request a new one.</p>
        <Button asChild className="w-full"><Link href="/forgot-password">Request new link</Link></Button>
      </div>
    )

  if (done)
    return (
      <div className="mx-auto max-w-sm space-y-4 text-center">
        <CheckCircle2 className="mx-auto size-10 text-emerald-600" />
        <h1 className="text-2xl font-semibold">Password updated</h1>
        <p className="text-sm text-muted-foreground">All other sessions have been signed out.</p>
        <Button asChild className="w-full"><Link href="/login">Sign in</Link></Button>
      </div>
    )

  return (
    <div className="mx-auto max-w-sm space-y-6">
      <h1 className="text-2xl font-semibold">Choose a new password</h1>
      <Form {...form}>
        <form
          noValidate
          className="space-y-4"
          onSubmit={form.handleSubmit(async ({ password }) => {
            setError(null)
            try {
              await authApi.resetPassword({ token, password })
              setDone(true)
            } catch (e) {
              setError(errorMessage(e))
            }
          })}
        >
          <TextField control={form.control} name="password" label="New password" type="password" autoComplete="new-password" description="10+ characters with upper, lower, number and symbol." />
          <TextField control={form.control} name="confirm" label="Confirm password" type="password" autoComplete="new-password" />
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <Button type="submit" className="w-full" disabled={form.formState.isSubmitting}>
            {form.formState.isSubmitting && <Loader2 className="animate-spin" />} Update password
          </Button>
        </form>
      </Form>
    </div>
  )
}

export default function ResetPasswordPage() {
  return <Suspense><ResetForm /></Suspense>
}
