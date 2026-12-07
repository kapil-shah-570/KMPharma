import { z } from "zod"

export const PROMO_TYPES = [
  { value: "percentage", label: "Percentage discount" },
  { value: "fixed_amount", label: "Fixed amount off" },
  { value: "quantity_discount", label: "Quantity-based discount" },
  { value: "buy_x_get_y", label: "Buy X get Y free" },
  { value: "bulk_order", label: "Bulk order offer" },
] as const

export const CAMPAIGNS = [
  { value: "general", label: "General" },
  { value: "festival", label: "Festival promotion" },
  { value: "seasonal", label: "Seasonal promotion" },
  { value: "new_product", label: "New product launch" },
  { value: "customer_specific", label: "Customer-specific scheme" },
  { value: "contractual", label: "Contractual discount" },
] as const

export const promotionSchema = z
  .object({
    name: z.string().min(3, "Required"),
    code: z.string().regex(/^[A-Z0-9_-]*$/, "Uppercase letters, numbers, - and _ only").optional(),
    type: z.enum(["percentage", "fixed_amount", "quantity_discount", "buy_x_get_y", "bulk_order"]),
    campaign: z.enum(["general", "festival", "seasonal", "new_product", "customer_specific", "contractual"]),
    value: z.number().min(0).optional(),
    minQty: z.number().int().min(1).optional(),
    buyQty: z.number().int().min(1).optional(),
    getQty: z.number().int().min(1).optional(),
    freeProductId: z.string().optional(),
    minOrderValue: z.number().min(0).optional(),
    maxDiscount: z.number().min(0).optional(),
    productIds: z.array(z.string()).min(1, "Select at least one product"),
    buyerCategories: z.array(z.string()),
    customerIds: z.array(z.string()),
    startsAt: z.string().min(1, "Required"),
    endsAt: z.string().min(1, "Required"),
    usageLimit: z.number().int().min(1).optional(),
  })
  .refine((v) => v.endsAt > v.startsAt, { path: ["endsAt"], message: "End must be after start" })
  .refine((v) => !["percentage", "fixed_amount", "quantity_discount", "bulk_order"].includes(v.type) || (v.value !== undefined && v.value > 0), { path: ["value"], message: "Enter the discount value" })
  .refine((v) => v.type !== "percentage" && v.type !== "quantity_discount" && v.type !== "bulk_order" ? true : (v.value ?? 0) <= 100, { path: ["value"], message: "Percentage cannot exceed 100" })
  .refine((v) => v.type !== "buy_x_get_y" || (!!v.buyQty && !!v.getQty), { path: ["getQty"], message: "Enter buy and get quantities" })
  .refine((v) => v.type !== "quantity_discount" || !!v.minQty, { path: ["minQty"], message: "Enter minimum quantity" })
  .refine((v) => v.type !== "bulk_order" || !!v.minOrderValue, { path: ["minOrderValue"], message: "Enter minimum order value" })
  .refine((v) => v.campaign !== "customer_specific" || v.customerIds.length > 0, { path: ["customerIds"], message: "Select at least one customer" })

export type PromotionValues = z.input<typeof promotionSchema>
export type PromotionInput = z.output<typeof promotionSchema>
