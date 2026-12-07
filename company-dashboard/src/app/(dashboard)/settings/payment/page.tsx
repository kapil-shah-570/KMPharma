"use client"

import { z } from "zod"
import { BadgeCheck, Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Form } from "@/components/ui/form"
import { FormSection } from "@/components/form/form-section"
import { TextField } from "@/components/form/fields"
import { PageSkeleton, ErrorState } from "@/components/common/states"
import { StatusBadge } from "@/components/common/status-badge"
import { usePayoutAccount, useSavePayoutAccount } from "@/features/organization/api"
import { useZodForm } from "@/hooks/use-zod-form"

const schema = z
  .object({
    bankName: z.string().min(2, "Required"),
    accountName: z.string().min(2, "Required"),
    accountNumber: z.string().regex(/^[0-9A-Za-z]{6,30}$/, "Enter a valid account number"),
    confirmAccountNumber: z.string(),
    branch: z.string().min(2, "Required"),
    swiftCode: z.string().regex(/^([A-Z0-9]{8}|[A-Z0-9]{11})?$/, "8 or 11 characters").optional(),
  })
  .refine((v) => v.accountNumber === v.confirmAccountNumber, { path: ["confirmAccountNumber"], message: "Account numbers do not match" })

export default function PaymentSettingsPage() {
  const q = usePayoutAccount()
  const save = useSavePayoutAccount()
  const form = useZodForm(schema, { bankName: "", accountName: "", accountNumber: "", confirmAccountNumber: "", branch: "", swiftCode: "" })

  if (q.isPending) return <PageSkeleton rows={3} />
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  const acct = q.data

  return (
    <>
      {acct && (
        <FormSection title="Current payout account">
          <dl className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-3">
            <div><dt className="text-muted-foreground">Bank</dt><dd className="font-medium">{acct.bankName}</dd></div>
            <div><dt className="text-muted-foreground">Account name</dt><dd className="font-medium">{acct.accountName}</dd></div>
            <div><dt className="text-muted-foreground">Account no.</dt><dd className="font-mono font-medium">{acct.accountNumberMasked}</dd></div>
            <div><dt className="text-muted-foreground">Branch</dt><dd className="font-medium">{acct.branch}</dd></div>
            <div><dt className="text-muted-foreground">Status</dt><dd>{acct.verified ? <span className="inline-flex items-center gap-1 text-emerald-700"><BadgeCheck className="size-4" /> Verified</span> : <StatusBadge status="pending" label="Verification pending" />}</dd></div>
          </dl>
        </FormSection>
      )}
      <FormSection title={acct ? "Change payout account" : "Add payout account"} description="Settlements are paid to this account. For your security, the full number is never displayed after saving and changes trigger re-verification and an email to the owner.">
        <Form {...form}>
          <form noValidate className="space-y-4" onSubmit={form.handleSubmit(({ confirmAccountNumber: _c, ...v }) => { void _c; save.mutate({ ...v, swiftCode: v.swiftCode || undefined }, { onSuccess: () => form.reset() }) })}>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <TextField control={form.control} name="bankName" label="Bank name" required />
              <TextField control={form.control} name="branch" label="Branch" required />
              <TextField control={form.control} name="accountName" label="Account holder name" required description="Must match your legal company name" />
              <TextField control={form.control} name="swiftCode" label="SWIFT code" />
              <TextField control={form.control} name="accountNumber" label="Account number" required autoComplete="off" />
              <TextField control={form.control} name="confirmAccountNumber" label="Confirm account number" required autoComplete="off" />
            </div>
            <div className="flex justify-end"><Button type="submit" disabled={save.isPending}>{save.isPending && <Loader2 className="animate-spin" />} Save payout account</Button></div>
          </form>
        </Form>
      </FormSection>
    </>
  )
}
