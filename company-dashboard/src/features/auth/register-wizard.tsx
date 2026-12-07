"use client"

import { useState } from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { z } from "zod"
import { Check, ChevronLeft, ChevronRight, Loader2 } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Form, FormItem, FormLabel } from "@/components/ui/form"
import { CheckboxField, SelectField, TextField } from "@/components/form/fields"
import { AddressFields, emptyAddress } from "@/components/shared/address-fields"
import { LicenseManager } from "@/components/shared/license-manager"
import { FileUpload } from "@/components/common/file-upload"
import { applyServerErrors, useZodForm } from "@/hooks/use-zod-form"
import { errorMessage } from "@/lib/api/errors"
import { addressSchema, emailSchema, optionalUrl, passwordSchema, phoneSchema } from "@/lib/validators"
import { cn } from "@/lib/utils"
import { useAuthStore } from "@/stores/auth-store"
import { orgApi } from "@/features/organization/api"
import { licenses } from "@/features/organization/api"
import type { FileRef } from "@/types/domain"
import { authApi } from "./api"
import { GoogleButton, OrDivider } from "./google-button"
import { EmailVerify } from "./email-verify"

const schema = z
  .object({
    owner: z.object({
      name: z.string().min(2, "Required"),
      designation: z.string().min(2, "Required"),
      email: emailSchema,
      phone: phoneSchema,
      password: passwordSchema,
      confirmPassword: z.string(),
    }),
    company: z.object({
      legalName: z.string().min(2, "Required"),
      type: z.enum(["manufacturer", "pharmaceutical_company", "authorized_distributor"]),
      registrationNumber: z.string().min(2, "Required"),
      panVatNumber: z.string().regex(/^[0-9A-Za-z-]{6,15}$/, "Enter a valid PAN/VAT number"),
      officialEmail: emailSchema,
      phone: phoneSchema,
      website: optionalUrl,
    }),
    address: addressSchema,
    acceptTerms: z.boolean().refine((v) => v, "You must accept the terms"),
  })
  .refine((v) => v.owner.password === v.owner.confirmPassword, { path: ["owner", "confirmPassword"], message: "Passwords do not match" })

type Values = z.input<typeof schema>

const STEPS = [
  { title: "Authorized contact", fields: ["owner"] },
  { title: "Company details", fields: ["company"] },
  { title: "Business address", fields: ["address"] },
  { title: "Review & create", fields: ["acceptTerms"] },
  { title: "Licenses & documents", fields: [] },
] as const

export function RegisterWizard() {
  const [step, setStep] = useState(0)
  const [logo, setLogo] = useState<FileRef[]>([])
  const [submitting, setSubmitting] = useState(false)
  const router = useRouter()
  const setSession = useAuthStore((s) => s.setSession)
  const setOrganization = useAuthStore((s) => s.setOrganization)
  const docs = licenses.useList({ limit: 50 }, { enabled: step === 4 })

  // Arriving from Google sign-in: the email is verified by Google and no password is needed.
  const sp = useSearchParams()
  const googleToken = sp.get("google") && /^[A-Za-z0-9_-]{20,80}$/.test(sp.get("google")!) ? sp.get("google")! : undefined
  const [emailTok, setEmailTok] = useState<string | undefined>()
  const [placeholderPw] = useState(() => `G!${crypto.getRandomValues(new Uint32Array(4)).join("")}aZ`)
  const form = useZodForm(schema, {
    owner: { name: googleToken ? sp.get("name") ?? "" : "", designation: "", email: googleToken ? sp.get("email") ?? "" : "", phone: "", password: googleToken ? placeholderPw : "", confirmPassword: googleToken ? placeholderPw : "" },
    company: { legalName: "", type: "manufacturer", registrationNumber: "", panVatNumber: "", officialEmail: "", phone: "", website: "" },
    address: emptyAddress,
    acceptTerms: false,
  })

  async function next() {
    if (step === 0 && !googleToken && !emailTok) { toast.error("Verify your email with the code we send you to continue."); return }
    const ok = await form.trigger(STEPS[step].fields as unknown as (keyof Values)[])
    if (ok) setStep((s) => s + 1)
  }

  async function create(values: z.output<typeof schema>) {
    try {
      const { confirmPassword: _omit, password, ...rest } = values.owner
      // The placeholder password only satisfies client validation in Google mode; it is never sent.
      const owner = googleToken ? rest : { ...rest, password }
      void _omit
      const session = await authApi.register({ owner, company: { ...values.company, website: values.company.website || undefined }, address: values.address, acceptTerms: true, googleToken, emailToken: googleToken ? undefined : emailTok })
      setSession(session)
      toast.success(googleToken ? "Account created with your Google sign-in." : "Account created. Check your email to verify your address.")
      setStep(4)
    } catch (e) {
      applyServerErrors(e, form.setError as never)
      toast.error(errorMessage(e))
    }
  }

  async function submitForVerification() {
    setSubmitting(true)
    try {
      if (logo[0]) await orgApi.setLogo(logo[0].id)
      const org = await orgApi.submitVerification()
      setOrganization(org)
      router.replace("/pending-approval")
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setSubmitting(false)
    }
  }

  const v = form.watch()
  const hasPrimaryLicense = docs.data?.items.some((d) => d.type === "manufacturing_license" || d.type === "distribution_license")

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Register your company</h1>
        <p className="text-sm text-muted-foreground">
          Already registered? <Link href="/login" className="font-medium text-primary hover:underline">Sign in</Link>
        </p>
      </div>

      <ol className="flex items-center gap-2" aria-label="Registration progress">
        {STEPS.map((s, i) => (
          <li key={s.title} className="flex flex-1 items-center gap-2">
            <span
              className={cn(
                "flex size-8 shrink-0 items-center justify-center rounded-full border text-xs font-semibold transition-colors",
                i < step && "border-primary bg-primary text-primary-foreground",
                i === step && "border-highlight bg-brand-50 text-primary ring-4 ring-brand-100 dark:bg-accent dark:ring-accent/50",
                i > step && "text-muted-foreground",
              )}
              aria-current={i === step ? "step" : undefined}
            >
              {i < step ? <Check className="size-3.5" /> : i + 1}
            </span>
            {i < STEPS.length - 1 && <span className={cn("h-px flex-1", i < step ? "bg-primary" : "bg-border")} />}
          </li>
        ))}
      </ol>
      <div className="flex items-baseline justify-between gap-3 border-b border-border/70 pb-3"><h2 className="text-lg font-semibold tracking-tight text-foreground">{STEPS[step].title}</h2><span className="shrink-0 text-xs font-medium text-muted-foreground">Step {step + 1} of {STEPS.length}</span></div>

      {!googleToken && step === 0 && (<div className="space-y-4"><GoogleButton label="Sign up with Google" /><OrDivider label="or register with email" /></div>)}
      {googleToken && <p className="rounded-lg bg-brand-50 px-3 py-2 text-sm text-brand-900 ring-1 ring-brand-100 dark:bg-accent dark:text-foreground">Signed in with Google as <b>{sp.get("email")}</b>. Complete your organization details to finish.</p>}
      <Form {...form}>
        <form onSubmit={form.handleSubmit(create)} className="space-y-6" noValidate>
          {step === 0 && (
            <div className="flex flex-col gap-4">
              <TextField control={form.control} name="owner.name" label="Full name" required autoComplete="name" />
              <TextField control={form.control} name="owner.designation" label="Designation" required placeholder="e.g. Managing Director" />
              <TextField control={form.control} name="owner.email" label="Email" type="email" required autoComplete="email" disabled={!!googleToken || !!emailTok} description={googleToken ? "Verified by Google" : undefined} />
              {!googleToken && <EmailVerify email={v.owner.email ?? ""} token={emailTok} onVerified={(t) => setEmailTok(t)} onReset={() => setEmailTok(undefined)} />}
              <TextField control={form.control} name="owner.phone" label="Mobile number" required autoComplete="tel" placeholder="+977 98XXXXXXXX" />
              {!googleToken && (<>
              <TextField control={form.control} name="owner.password" label="Password" type="password" required autoComplete="new-password" description="10+ characters with upper, lower, number and symbol." />
              <TextField control={form.control} name="owner.confirmPassword" label="Confirm password" type="password" required autoComplete="new-password" />

              </>)}
            </div>
          )}
          {step === 1 && (
            <div className="flex flex-col gap-4">
              <TextField control={form.control} name="company.legalName" label="Legal company name" required autoComplete="organization" />
              <SelectField
                control={form.control}
                name="company.type"
                label="Business type"
                required
                options={[
                  { value: "manufacturer", label: "Pharmaceutical manufacturer" },
                  { value: "pharmaceutical_company", label: "Pharmaceutical company / marketer" },
                  { value: "authorized_distributor", label: "Authorized distributor" },
                ]}
              />
              <TextField control={form.control} name="company.registrationNumber" label="Company registration number" required />
              <TextField control={form.control} name="company.panVatNumber" label="PAN / VAT number" required />
              <TextField control={form.control} name="company.officialEmail" label="Official email" type="email" required />
              <TextField control={form.control} name="company.phone" label="Office phone" required />
              <TextField control={form.control} name="company.website" label="Website" placeholder="https://" />
            </div>
          )}
          {step === 2 && <AddressFields control={form.control} prefix="address" singleColumn />}
          {step === 3 && (
            <div className="space-y-4">
              <dl className="divide-y divide-border/70 rounded-xl border bg-surface/60 text-sm">
                {[
                  ["Contact", `${v.owner.name} (${v.owner.designation})`],
                  ["Contact email", v.owner.email],
                  ["Company", v.company.legalName],
                  ["Registration no.", v.company.registrationNumber],
                  ["PAN / VAT", v.company.panVatNumber],
                  ["Official email", v.company.officialEmail],
                  ["Address", [v.address.line1, v.address.city, v.address.district, v.address.province, v.address.country].filter(Boolean).join(", ")],
                ].map(([k, val]) => (
                  <div key={k} className="flex flex-col gap-0.5 px-4 py-2.5"><dt className="text-xs text-muted-foreground">{k}</dt><dd className="font-medium text-foreground">{val}</dd></div>
                ))}
              </dl>
              <CheckboxField control={form.control} name="acceptTerms" label="I confirm the information is accurate and I accept the marketplace seller terms, privacy policy and regulatory compliance obligations." />
              <p className="text-sm text-muted-foreground">Next you&apos;ll upload your company logo and license documents for verification.</p>
            </div>
          )}

          {step < 4 && (
            <div className="flex justify-between">
              <Button type="button" variant="outline" className="h-11" disabled={step === 0} onClick={() => setStep((s) => s - 1)}><ChevronLeft /> Back</Button>
              {step < 3 ? (
                <Button type="button" className="h-11 min-w-32" onClick={next}>Continue <ChevronRight /></Button>
              ) : (
                <Button type="submit" disabled={form.formState.isSubmitting}>
                  {form.formState.isSubmitting && <Loader2 className="animate-spin" />} Create account
                </Button>
              )}
            </div>
          )}
        </form>
      </Form>

      {step === 4 && (
        <div className="space-y-6">
          <FormItem>
            <FormLabel>Company logo</FormLabel>
            <FileUpload purpose="logo" multiple={false} accept="image/png,image/jpeg,image/webp" maxSizeMb={2} value={logo} onChange={setLogo} />
          </FormItem>
          <div className="space-y-2">
            <p className="text-sm font-medium">Regulatory documents</p>
            <p className="text-sm text-muted-foreground">Upload a manufacturing or distribution license (required), product registrations where applicable, and supporting certificates with their expiry dates.</p>
            <LicenseManager />
          </div>
          <div className="flex justify-end">
            <Button onClick={submitForVerification} disabled={!hasPrimaryLicense || submitting}>
              {submitting && <Loader2 className="animate-spin" />} Submit for verification
            </Button>
          </div>
          {!hasPrimaryLicense && <p className="text-right text-xs text-muted-foreground">Add a manufacturing or distribution license to continue.</p>}
        </div>
      )}
    </div>
  )
}
