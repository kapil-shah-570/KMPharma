"use client"

import { useState } from "react"
import { z } from "zod"
import { format } from "date-fns"
import { Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Form } from "@/components/ui/form"
import { SelectField, TextField, TextareaField } from "@/components/form/fields"
import { useZodForm } from "@/hooks/use-zod-form"
import { env } from "@/lib/env"
import { money } from "@/lib/format"
import type { Invoice } from "@/types/domain"
import { creditNotes, payments } from "./api"

export function RecordPaymentDialog({ invoice, trigger }: { invoice: Invoice; trigger: React.ReactNode }) {
  const [open, setOpen] = useState(false)
  const schema = z.object({
    amount: z.number({ error: "Required" }).positive().max(invoice.balance, `Cannot exceed balance of ${money(invoice.balance)}`),
    method: z.enum(["bank_transfer", "card", "wallet", "cheque", "cash", "gateway"]),
    reference: z.string().min(2, "Required"),
    receivedAt: z.string().min(1, "Required"),
  })
  const form = useZodForm(schema, { amount: invoice.balance, method: "bank_transfer", reference: "", receivedAt: format(new Date(), "yyyy-MM-dd") })
  const create = payments.useCreate({ success: "Payment recorded", invalidate: ["invoices", "customers", "orders"], onSuccess: () => setOpen(false) })
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Record payment — {invoice.number}</DialogTitle>
          <DialogDescription>{invoice.buyer.name} · Balance {money(invoice.balance)}</DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form noValidate className="space-y-4" onSubmit={form.handleSubmit((v) => create.mutate({ ...v, invoiceId: invoice.id }))}>
            <div className="grid grid-cols-2 gap-4">
              <TextField control={form.control} name="amount" label={`Amount (${env.currency})`} type="number" required />
              <TextField control={form.control} name="receivedAt" label="Received on" type="date" required />
              <SelectField control={form.control} name="method" label="Method" options={[
                { value: "bank_transfer", label: "Bank transfer" }, { value: "cheque", label: "Cheque" }, { value: "cash", label: "Cash" },
                { value: "wallet", label: "Digital wallet" }, { value: "card", label: "Card" }, { value: "gateway", label: "Payment gateway" },
              ]} />
              <TextField control={form.control} name="reference" label="Reference / UTR" required />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={create.isPending}>{create.isPending && <Loader2 className="animate-spin" />} Record</Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  )
}

export function CreditNoteDialog({ invoice, trigger }: { invoice: Invoice; trigger: React.ReactNode }) {
  const [open, setOpen] = useState(false)
  const schema = z.object({ amount: z.number({ error: "Required" }).positive().max(invoice.total, "Cannot exceed invoice total"), reason: z.string().min(5, "Provide a reason") })
  const form = useZodForm(schema, { amount: undefined as unknown as number, reason: "" })
  const create = creditNotes.useCreate({ success: "Credit note issued", invalidate: ["invoices", "customers"], onSuccess: () => { setOpen(false); form.reset() } })
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Issue credit note — {invoice.number}</DialogTitle><DialogDescription>{invoice.buyer.name} · Invoice total {money(invoice.total)}</DialogDescription></DialogHeader>
        <Form {...form}>
          <form noValidate className="space-y-4" onSubmit={form.handleSubmit((v) => create.mutate({ ...v, invoiceId: invoice.id }))}>
            <TextField control={form.control} name="amount" label={`Amount (${env.currency})`} type="number" required />
            <TextareaField control={form.control} name="reason" label="Reason" required rows={3} />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={create.isPending}>{create.isPending && <Loader2 className="animate-spin" />} Issue</Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  )
}
