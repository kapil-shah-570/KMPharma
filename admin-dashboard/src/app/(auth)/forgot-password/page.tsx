"use client"

import { useState } from "react"
import Link from "next/link"
import { z } from "zod"
import { Loader2, MailCheck } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Form } from "@/components/ui/form"
import { TextField } from "@/components/form/fields"
import { useZodForm } from "@/hooks/use-zod-form"
import { authApi } from "@/features/auth/api"
import { errorMessage } from "@/lib/api/errors"
import { emailSchema } from "@/lib/validators"

const schema = z.object({ email: emailSchema })

export default function ForgotPasswordPage() {
  const [sent, setSent] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const form = useZodForm(schema, { email: "" })

  if (sent)
    return (
      <div className="mx-auto max-w-sm space-y-4 text-center">
        <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-accent text-primary"><MailCheck /></div>
        <h1 className="text-2xl font-semibold">Check your email</h1>
        <p className="text-sm text-muted-foreground">If an account exists for <b>{sent}</b>, we&apos;ve sent a link to reset your password. The link expires in 30 minutes.</p>
        <Button asChild variant="outline" className="w-full"><Link href="/login">Back to sign in</Link></Button>
      </div>
    )

  return (
    <div className="mx-auto max-w-sm space-y-6">
      <div className="space-y-2">
        <h1 className="text-2xl font-semibold">Reset your password</h1>
        <p className="text-sm text-muted-foreground">Enter your administrator email and we&apos;ll send you a reset link.</p>
      </div>
      <Form {...form}>
        <form
          className="space-y-4"
          noValidate
          onSubmit={form.handleSubmit(async ({ email }) => {
            setError(null)
            try {
              await authApi.forgotPassword(email)
              setSent(email)
            } catch (e) {
              setError(errorMessage(e))
            }
          })}
        >
          <TextField control={form.control} name="email" label="Email" type="email" autoComplete="email" />
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <Button type="submit" className="w-full" disabled={form.formState.isSubmitting}>
            {form.formState.isSubmitting && <Loader2 className="animate-spin" />} Send reset link
          </Button>
          <p className="text-center text-sm"><Link href="/login" className="text-primary hover:underline">Back to sign in</Link></p>
        </form>
      </Form>
    </div>
  )
}
