"use client"

import { useState } from "react"
import { Loader2 } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { FileUpload } from "@/components/common/file-upload"
import { money } from "@/lib/format"
import { isPaymentRedirect } from "@/lib/safe-url"
import type { FileRef, Invoice } from "@/types/domain"
import { usePayInvoice } from "./api"

const PROVIDERS = [{ id: "esewa", name: "eSewa" }, { id: "khalti", name: "Khalti" }, { id: "connectips", name: "connectIPS" }]

export function PayDialog({ invoice, trigger }: { invoice: Invoice; trigger: React.ReactNode }) {
  const [open, setOpen] = useState(false)
  const [method, setMethod] = useState<"gateway" | "bank_transfer" | "cheque">("gateway")
  const [provider, setProvider] = useState("")
  const [amount, setAmount] = useState(invoice.balance)
  const [reference, setReference] = useState("")
  const [proof, setProof] = useState<FileRef[]>([])
  const pay = usePayInvoice()
  const valid = amount > 0 && amount <= invoice.balance && (method === "gateway" ? !!provider : reference.trim().length >= 3 && proof.length > 0)

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Pay {invoice.number}</DialogTitle><DialogDescription>{invoice.supplier.name} · balance {money(invoice.balance)}</DialogDescription></DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2"><Label htmlFor="amt">Amount</Label><Input id="amt" type="number" min={1} max={invoice.balance} value={amount} onChange={(e) => setAmount(Number(e.target.value))} /></div>
          <RadioGroup value={method} onValueChange={(v) => setMethod(v as typeof method)} className="space-y-1">
            <label className="flex items-center gap-2 text-sm"><RadioGroupItem value="gateway" /> Pay online</label>
            <label className="flex items-center gap-2 text-sm"><RadioGroupItem value="bank_transfer" /> Bank transfer (upload proof)</label>
            <label className="flex items-center gap-2 text-sm"><RadioGroupItem value="cheque" /> Cheque deposit (upload proof)</label>
          </RadioGroup>
          {method === "gateway" ? (
            <div className="flex flex-wrap gap-2">{PROVIDERS.map((p) => <Button key={p.id} type="button" size="sm" variant={provider === p.id ? "default" : "outline"} onClick={() => setProvider(p.id)}>{p.name}</Button>)}</div>
          ) : (
            <>
              <div className="space-y-2"><Label htmlFor="ref">Transaction / cheque reference</Label><Input id="ref" value={reference} onChange={(e) => setReference(e.target.value)} /></div>
              <FileUpload purpose="attachment" multiple={false} accept="image/*,.pdf" value={proof} onChange={setProof} label="Upload payment proof" />
              <p className="text-xs text-muted-foreground">Offline payments are applied after the supplier verifies receipt.</p>
            </>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
          <Button disabled={!valid || pay.isPending} onClick={() => pay.mutate({ invoiceId: invoice.id, method, provider: provider || undefined, reference: reference || undefined, proofFileId: proof[0]?.id, amount }, {
            onSuccess: (r) => {
              if (isPaymentRedirect(r.redirectUrl)) window.location.href = r.redirectUrl
              else { toast.success("Payment submitted for verification"); setOpen(false) }
            },
          })}>
            {pay.isPending && <Loader2 className="animate-spin" />} {method === "gateway" ? "Continue to payment" : "Submit payment"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
