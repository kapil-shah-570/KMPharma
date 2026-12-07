"use client"

import { useState } from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { z } from "zod"
import { Check, ChevronLeft, ChevronRight, Loader2 } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Form } from "@/components/ui/form"
import { CheckboxField, SelectField, TextField } from "@/components/form/fields"
import { AddressFields, emptyAddress } from "@/components/shared/address-fields"
import { LicenseManager } from "@/components/shared/license-manager"
import { applyServerErrors, useZodForm } from "@/hooks/use-zod-form"
import { errorMessage } from "@/lib/api/errors"
import { addressSchema, emailSchema, optionalUrl, passwordSchema, phoneSchema } from "@/lib/validators"
import { cn } from "@/lib/utils"
import { useAuthStore } from "@/stores/auth-store"
import { orgApi } from "@/features/organization/api"
import { licenses } from "@/features/organization/api"
import { BUYER_TYPE_LABELS } from "@/lib/permissions"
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
    organization: z.object({
      legalName: z.string().min(2, "Required"),
      type: z.enum(["retail_pharmacy", "medical_store", "hospital", "clinic", "nursing_home", "wholesaler", "distributor", "diagnostic_center", "healthcare_institution"]),
      registrationNumber: z.string().min(2, "Required"),
      panVatNumber: z.string().regex(/^[0-9A-Za-z-]{6,15}$/, "Enter a valid PAN/VAT number"),
      email: emailSchema,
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
  { title: "Organization details", fields: ["organization"] },
  { title: "Business address", fields: ["address"] },
  { title: "Review & create", fields: ["acceptTerms"] },
  { title: "Licenses & documents", fields: [] },
] as const

export function RegisterWizard() {
  const [step, setStep] = useState(0)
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
    organization: { legalName: "", type: "retail_pharmacy", registrationNumber: "", panVatNumber: "", email: "", phone: "", website: "" },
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
      const session = await authApi.register({ owner, organization: { ...values.organization, website: values.organization.website || undefined }, address: values.address, acceptTerms: true, googleToken, emailToken: googleToken ? undefined : emailTok })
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
  const hasPrimaryLicense = docs.data?.items.some((d) => ["pharmacy_license", "institutional_license", "wholesale_license"].includes(d.type))

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Register as a buyer</h1>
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
              <TextField control={form.control} name="organization.legalName" label="Business / institution name" required autoComplete="organization" />
              <SelectField
                control={form.control}
                name="organization.type"
                label="Organization type"
                required
                options={Object.entries(BUYER_TYPE_LABELS).map(([value, label]) => ({ value, label }))}
                description="Determines which products and prices you're eligible for."
              />
              <TextField control={form.control} name="organization.registrationNumber" label="Registration number" required />
              <TextField control={form.control} name="organization.panVatNumber" label="PAN / VAT number" required />
              <TextField control={form.control} name="organization.email" label="Business email" type="email" required />
              <TextField control={form.control} name="organization.phone" label="Business phone" required />
              <TextField control={form.control} name="organization.website" label="Website" placeholder="https://" />
            </div>
          )}
          {step === 2 && <AddressFields control={form.control} prefix="address" singleColumn />}
          {step === 3 && (
            <div className="space-y-4">
              <dl className="divide-y divide-border/70 rounded-xl border bg-surface/60 text-sm">
                {[
                  ["Contact", `${v.owner.name} (${v.owner.designation})`],
                  ["Contact email", v.owner.email],
                  ["Organization", v.organization.legalName],
                  ["Type", BUYER_TYPE_LABELS[v.organization.type]],
                  ["Registration no.", v.organization.registrationNumber],
                  ["PAN / VAT", v.organization.panVatNumber],
                  ["Business email", v.organization.email],
                  ["Address", [v.address.line1, v.address.city, v.address.district, v.address.province, v.address.country].filter(Boolean).join(", ")],
                ].map(([k, val]) => (
                  <div key={k} className="flex flex-col gap-0.5 px-4 py-2.5"><dt className="text-xs text-muted-foreground">{k}</dt><dd className="font-medium text-foreground">{val}</dd></div>
                ))}
              </dl>
              <CheckboxField control={form.control} name="acceptTerms" label="I confirm the information is accurate, that we are a licensed business buyer, and I accept the marketplace buyer terms, privacy policy and regulatory obligations (including prescription-drug handling)." />
              <p className="text-sm text-muted-foreground">Next you&apos;ll upload your business and pharmacy/institutional licenses. You can add more branches after verification.</p>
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
          <div className="space-y-2">
            <p className="text-sm font-medium">Regulatory documents</p>
            <p className="text-sm text-muted-foreground">Upload your business registration and a pharmacy, institutional or wholesale license (required), plus any supporting documents with their expiry dates.</p>
            <LicenseManager />
          </div>
          <div className="flex justify-end">
            <Button onClick={submitForVerification} disabled={!hasPrimaryLicense || submitting}>
              {submitting && <Loader2 className="animate-spin" />} Submit for verification
            </Button>
          </div>
          {!hasPrimaryLicense && <p className="text-right text-xs text-muted-foreground">Add a pharmacy, institutional or wholesale license to continue.</p>}
        </div>
      )}
    </div>
  )
}
