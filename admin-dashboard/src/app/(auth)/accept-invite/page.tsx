"use client"

import { Suspense, useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { z } from "zod"
import { Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Form } from "@/components/ui/form"
import { TextField } from "@/components/form/fields"
import { authApi } from "@/features/auth/api"
import { useZodForm } from "@/hooks/use-zod-form"
import { errorMessage } from "@/lib/api/errors"
import { passwordSchema } from "@/lib/validators"

const schema = z.object({ name: z.string().min(2), password: passwordSchema, confirm: z.string() }).refine((v) => v.password === v.confirm, { path: ["confirm"], message: "Passwords do not match" })

function Accept() {
  const token = useSearchParams().get("token")
  const router = useRouter()
  const [error, setError] = useState<string | null>(null)
  const form = useZodForm(schema, { name: "", password: "", confirm: "" })
  if (!token) return <p className="text-sm text-destructive">Invalid invitation link.</p>
  return (
    <div className="space-y-5">
      <h1 className="text-xl font-semibold">Activate administrator account</h1>
      <Form {...form}>
        <form noValidate className="space-y-4" onSubmit={form.handleSubmit(async ({ name, password }) => {
          setError(null)
          try { const r = await authApi.acceptInvite({ token, name, password }); router.replace(`/setup-2fa?token=${encodeURIComponent(r.enrolmentToken)}`) } catch (e) { setError(errorMessage(e)) }
        })}>
          <TextField control={form.control} name="name" label="Full name" autoComplete="name" />
          <TextField control={form.control} name="password" label="Password" type="password" autoComplete="new-password" description="Use a long, unique passphrase." />
          <TextField control={form.control} name="confirm" label="Confirm password" type="password" autoComplete="new-password" />
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <Button type="submit" className="w-full" disabled={form.formState.isSubmitting}>{form.formState.isSubmitting && <Loader2 className="animate-spin" />} Continue to 2FA setup</Button>
        </form>
      </Form>
    </div>
  )
}

export default function AcceptInvitePage() { return <Suspense><Accept /></Suspense> }
