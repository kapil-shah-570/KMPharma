import { z } from "zod"

export const RULE_TYPES = [
  { value: "standard", label: "Standard wholesale" },
  { value: "quantity_tier", label: "Quantity-based tiers" },
  { value: "buyer_category", label: "Buyer category" },
  { value: "contract", label: "Contract price" },
  { value: "negotiated", label: "Negotiated (customer-specific)" },
] as const

export const BUYER_CATEGORIES = [
  { value: "pharmacy", label: "Pharmacy" },
  { value: "hospital", label: "Hospital" },
  { value: "clinic", label: "Clinic" },
  { value: "distributor", label: "Distributor" },
  { value: "wholesaler", label: "Wholesale dealer" },
]

export const priceRuleSchema = z
  .object({
    name: z.string().min(2, "Required"),
    type: z.enum(["standard", "quantity_tier", "buyer_category", "contract", "negotiated"]),
    productId: z.string().min(1, "Select a product"),
    variantId: z.string().optional(),
    buyerCategory: z.string().optional(),
    customerId: z.string().optional(),
    contractId: z.string().optional(),
    tiers: z
      .array(z.object({ minQty: z.number({ error: "Required" }).int().min(1), maxQty: z.number().int().min(1).optional(), unitPrice: z.number({ error: "Required" }).positive() }))
      .min(1, "Add at least one price"),
    minOrderQty: z.number().int().min(1).optional(),
    maxOrderQty: z.number().int().min(1).optional(),
    effectiveFrom: z.string().min(1, "Required"),
    effectiveTo: z.string().optional(),
    priority: z.number().int().min(0).max(100),
    reason: z.string().optional(),
  })
  .refine((v) => v.type !== "buyer_category" || !!v.buyerCategory, { path: ["buyerCategory"], message: "Select a buyer category" })
  .refine((v) => (v.type !== "negotiated" && v.type !== "contract") || !!v.customerId, { path: ["customerId"], message: "Select a customer" })
  .refine((v) => !v.effectiveTo || v.effectiveTo > v.effectiveFrom, { path: ["effectiveTo"], message: "Must be after start date" })
  .refine(
    (v) => {
      const t = [...v.tiers].sort((a, b) => a.minQty - b.minQty)
      return t.every((tier, i) => i === 0 || tier.minQty > (t[i - 1].maxQty ?? t[i - 1].minQty))
    },
    { path: ["tiers"], message: "Quantity tiers must not overlap" },
  )

export type PriceRuleValues = z.input<typeof priceRuleSchema>
export type PriceRuleInput = z.output<typeof priceRuleSchema>
