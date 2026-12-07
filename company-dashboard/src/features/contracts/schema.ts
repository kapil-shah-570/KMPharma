import { z } from "zod"

export const contractSchema = z
  .object({
    title: z.string().min(3, "Required"),
    customerId: z.string().min(1, "Select a buyer"),
    items: z.array(z.object({ productId: z.string().min(1, "Select product"), productName: z.string().optional(), unitPrice: z.number({ error: "Required" }).positive(), minQty: z.number().int().min(1).optional() })).min(1, "Add at least one product"),
    commitmentType: z.enum(["none", "value", "quantity"]),
    commitmentAmount: z.number().positive().optional(),
    startsAt: z.string().min(1, "Required"),
    endsAt: z.string().min(1, "Required"),
    autoRenew: z.boolean(),
    renewalReminderDays: z.number().int().min(0).max(180),
    paymentTerms: z.string().optional(),
    attachmentIds: z.array(z.string()),
  })
  .refine((v) => v.endsAt > v.startsAt, { path: ["endsAt"], message: "End date must be after start" })
  .refine((v) => v.commitmentType === "none" || !!v.commitmentAmount, { path: ["commitmentAmount"], message: "Enter the commitment amount" })
  .refine((v) => new Set(v.items.map((i) => i.productId)).size === v.items.length, { path: ["items"], message: "Each product can appear only once" })

export type ContractValues = z.input<typeof contractSchema>
export type ContractInput = z.output<typeof contractSchema>
