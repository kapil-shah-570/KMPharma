"use client"

import { useState } from "react"
import { z } from "zod"
import { Loader2, Plus } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Form } from "@/components/ui/form"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { SelectField, TextField, TextareaField } from "@/components/form/fields"
import { branches } from "@/features/organization/api"
import { useZodForm } from "@/hooks/use-zod-form"
import { date, money, num } from "@/lib/format"
import type { InventoryItem } from "@/types/domain"
import { inventory, useAdjustInventory, usePurchaseHistory } from "./api"

const addSchema = z.object({
  branchId: z.string().min(1, "Required"),
  productName: z.string().min(2, "Required"),
  genericName: z.string().optional(),
  strength: z.string().optional(),
  batchNumber: z.string().min(1, "Required"),
  expiresAt: z.string().min(1, "Required"),
  quantity: z.number({ error: "Required" }).int().min(0),
  unit: z.string().min(1, "Required"),
  unitCost: z.number().min(0).optional(),
  reorderLevel: z.number().int().min(0).optional(),
})

export function AddStockDialog() {
  const [open, setOpen] = useState(false)
  const br = branches.useList({ limit: 100 }, { enabled: open })
  const init = { branchId: "", productName: "", batchNumber: "", expiresAt: "", quantity: undefined as unknown as number, unit: "units" }
  const form = useZodForm(addSchema, init)
  const create = inventory.useCreate({ success: "Stock added", invalidate: ["inventory-movements"], onSuccess: () => { setOpen(false); form.reset(init) } })
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button variant="outline"><Plus /> Add opening / off-platform stock</Button></DialogTrigger>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader><DialogTitle>Add stock manually</DialogTitle><DialogDescription>Marketplace purchases are added automatically from goods receipts.</DialogDescription></DialogHeader>
        <Form {...form}>
          <form noValidate className="grid grid-cols-1 gap-4 sm:grid-cols-2" onSubmit={form.handleSubmit((v) => create.mutate(v))}>
            <SelectField control={form.control} name="branchId" label="Branch" required options={(br.data?.items ?? []).map((b) => ({ value: b.id, label: b.name }))} className="sm:col-span-2" />
            <TextField control={form.control} name="productName" label="Product" required className="sm:col-span-2" />
            <TextField control={form.control} name="genericName" label="Generic" />
            <TextField control={form.control} name="strength" label="Strength" />
            <TextField control={form.control} name="batchNumber" label="Batch" required />
            <TextField control={form.control} name="expiresAt" label="Expiry" type="date" required />
            <TextField control={form.control} name="quantity" label="Quantity" type="number" required />
            <TextField control={form.control} name="unit" label="Unit" required />
            <TextField control={form.control} name="unitCost" label="Unit cost" type="number" />
            <TextField control={form.control} name="reorderLevel" label="Reorder level" type="number" />
            <DialogFooter className="sm:col-span-2"><Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button type="submit" disabled={create.isPending}>{create.isPending && <Loader2 className="animate-spin" />} Add</Button></DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  )
}

const TYPES = [
  { value: "dispense", label: "Dispensed / consumed" },
  { value: "adjustment_out", label: "Count correction (decrease)" },
  { value: "adjustment_in", label: "Count correction (increase)" },
  { value: "damaged", label: "Damaged" },
  { value: "expired_writeoff", label: "Expired write-off" },
  { value: "transfer_out", label: "Transfer to another branch" },
  { value: "return_to_supplier", label: "Returned to supplier" },
] as const

export function AdjustDialog({ item, trigger }: { item: InventoryItem; trigger: React.ReactNode }) {
  const [open, setOpen] = useState(false)
  const br = branches.useList({ limit: 100 }, { enabled: open })
  const schema = z
    .object({ type: z.enum(["dispense", "adjustment_in", "adjustment_out", "damaged", "expired_writeoff", "transfer_out", "return_to_supplier"]), quantity: z.number({ error: "Required" }).int().min(1), reason: z.string().min(3, "Required"), toBranchId: z.string().optional() })
    .refine((v) => v.type === "adjustment_in" || v.quantity <= item.quantity, { path: ["quantity"], message: `Only ${item.quantity} on hand` })
    .refine((v) => v.type !== "transfer_out" || !!v.toBranchId, { path: ["toBranchId"], message: "Select destination branch" })
  const form = useZodForm(schema, { type: "dispense", quantity: undefined as unknown as number, reason: "" })
  const adjust = useAdjustInventory()
  const type = form.watch("type")
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Adjust {item.product.name}</DialogTitle><DialogDescription>Batch {item.batchNumber} · {item.branch.name} · {num(item.quantity)} {item.unit} on hand</DialogDescription></DialogHeader>
        <Form {...form}>
          <form noValidate className="space-y-4" onSubmit={form.handleSubmit((v) => adjust.mutate({ ...v, itemId: item.id }, { onSuccess: () => { setOpen(false); form.reset() } }))}>
            <SelectField control={form.control} name="type" label="Type" options={[...TYPES]} />
            {type === "transfer_out" && <SelectField control={form.control} name="toBranchId" label="To branch" options={(br.data?.items ?? []).filter((b) => b.id !== item.branch.id).map((b) => ({ value: b.id, label: b.name }))} />}
            <TextField control={form.control} name="quantity" label="Quantity" type="number" required />
            <TextareaField control={form.control} name="reason" label="Reason / reference" required rows={2} />
            <DialogFooter><Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button type="submit" disabled={adjust.isPending}>{adjust.isPending && <Loader2 className="animate-spin" />} Save</Button></DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  )
}

export function HistoryDialog({ item, trigger }: { item: InventoryItem; trigger: React.ReactNode }) {
  const [open, setOpen] = useState(false)
  const h = usePurchaseHistory(open ? item.id : undefined)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader><DialogTitle>Supplier purchase history — {item.product.name}</DialogTitle></DialogHeader>
        {h.isLoading ? <p className="text-sm text-muted-foreground">Loading…</p> : !h.data?.length ? <p className="text-sm text-muted-foreground">No marketplace purchases recorded for this product.</p> : (
          <Table>
            <TableHeader><TableRow><TableHead>Order</TableHead><TableHead>Supplier</TableHead><TableHead className="text-right">Qty</TableHead><TableHead className="text-right">Unit price</TableHead><TableHead>Received</TableHead></TableRow></TableHeader>
            <TableBody>{h.data.map((r) => <TableRow key={r.orderId}><TableCell>{r.orderNumber}</TableCell><TableCell>{r.supplierName}</TableCell><TableCell className="text-right tabular-nums">{num(r.quantity)}</TableCell><TableCell className="text-right tabular-nums">{money(r.unitPrice)}</TableCell><TableCell>{date(r.receivedAt)}</TableCell></TableRow>)}</TableBody>
          </Table>
        )}
      </DialogContent>
    </Dialog>
  )
}
