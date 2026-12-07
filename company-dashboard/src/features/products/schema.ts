import { z } from "zod"

export const DOSAGE_FORMS = ["tablet", "capsule", "syrup", "suspension", "injection", "infusion", "ointment", "cream", "gel", "drops", "inhaler", "powder", "sachet", "suppository", "patch", "spray", "other"] as const
export const UNITS = ["strip", "box", "bottle", "vial", "ampoule", "tube", "sachet", "piece", "pack", "carton"] as const
export const PRESCRIPTION_CLASSES = [
  { value: "otc", label: "OTC (over the counter)" },
  { value: "prescription", label: "Prescription only (Rx)" },
  { value: "controlled", label: "Controlled substance" },
  { value: "narcotic", label: "Narcotic / psychotropic" },
]
export const STORAGE_CONDITIONS = [
  { value: "room_temperature", label: "Room temperature (15–30°C)" },
  { value: "cool", label: "Cool (8–15°C)" },
  { value: "refrigerated", label: "Refrigerated (2–8°C)" },
  { value: "frozen", label: "Frozen (below −15°C)" },
]
export const AVAILABILITY = [
  { value: "in_stock", label: "In stock" },
  { value: "out_of_stock", label: "Out of stock" },
  { value: "made_to_order", label: "Made to order" },
  { value: "discontinued", label: "Discontinued" },
]

const variantSchema = z.object({
  id: z.string().optional(),
  name: z.string().min(1, "Required"),
  sku: z.string().min(2, "Required"),
  gtin: z.string().regex(/^(\d{8}|\d{12,14})?$/, "GTIN must be 8, 12, 13 or 14 digits").optional(),
  packageSize: z.string().min(1, "Required"),
  strength: z.string().optional(),
  mrp: z.number().min(0).optional(),
  wholesalePrice: z.number({ error: "Required" }).positive("Must be greater than 0"),
  minOrderQty: z.number({ error: "Required" }).int().min(1),
  maxOrderQty: z.number().int().min(1).optional(),
  status: z.enum(["active", "inactive"]),
})

export const productSchema = z
  .object({
    name: z.string().min(2, "Required"),
    brandName: z.string().min(1, "Required"),
    genericName: z.string().min(2, "Required"),
    manufacturer: z.string().min(2, "Required"),
    description: z.string().max(5000).optional(),
    categoryId: z.string().min(1, "Select a category"),
    activeIngredients: z.array(z.object({ name: z.string().min(1, "Required"), strength: z.string().min(1, "Required") })).min(1, "Add at least one ingredient"),
    strength: z.string().min(1, "Required"),
    dosageForm: z.string().min(1, "Required"),
    packageSize: z.string().min(1, "Required"),
    unit: z.string().min(1, "Required"),
    sku: z.string().min(2, "Required").regex(/^[A-Za-z0-9._-]+$/, "Letters, numbers, . _ - only"),
    gtin: z.string().regex(/^(\d{8}|\d{12,14})?$/, "GTIN must be 8, 12, 13 or 14 digits").optional(),
    imageIds: z.array(z.string()),
    registrationNumber: z.string().optional(),
    regulatoryClass: z.string().optional(),
    storage: z.object({
      condition: z.enum(["room_temperature", "cool", "refrigerated", "frozen"]),
      minTempC: z.number().optional(),
      maxTempC: z.number().optional(),
      notes: z.string().optional(),
    }),
    prescriptionClass: z.enum(["otc", "prescription", "controlled", "narcotic"]),
    mrp: z.number().min(0).optional(),
    wholesalePrice: z.number({ error: "Required" }).positive("Must be greater than 0"),
    tax: z.object({ taxable: z.boolean(), rate: z.number().min(0).max(100), hsCode: z.string().optional(), inclusive: z.boolean() }),
    minOrderQty: z.number({ error: "Required" }).int().min(1, "At least 1"),
    maxOrderQty: z.number().int().min(1).optional(),
    availability: z.enum(["in_stock", "out_of_stock", "made_to_order", "discontinued"]),
    variants: z.array(variantSchema),
    submitForApproval: z.boolean().optional(),
  })
  .refine((v) => v.mrp === undefined || v.wholesalePrice <= v.mrp, { path: ["wholesalePrice"], message: "Wholesale price cannot exceed MRP" })
  .refine((v) => v.maxOrderQty === undefined || v.maxOrderQty >= v.minOrderQty, { path: ["maxOrderQty"], message: "Must be ≥ minimum order quantity" })
  .refine((v) => v.storage.minTempC === undefined || v.storage.maxTempC === undefined || v.storage.minTempC < v.storage.maxTempC, { path: ["storage", "maxTempC"], message: "Max must be above min" })

export type ProductFormValues = z.input<typeof productSchema>
export type ProductInput = z.output<typeof productSchema>

export const emptyProduct: ProductFormValues = {
  name: "", brandName: "", genericName: "", manufacturer: "", description: "", categoryId: "",
  activeIngredients: [{ name: "", strength: "" }], strength: "", dosageForm: "", packageSize: "", unit: "", sku: "", gtin: "",
  imageIds: [], registrationNumber: "", regulatoryClass: "", storage: { condition: "room_temperature", notes: "" },
  prescriptionClass: "prescription", wholesalePrice: undefined as unknown as number, tax: { taxable: true, rate: 13, hsCode: "", inclusive: false },
  minOrderQty: 1, availability: "in_stock", variants: [], submitForApproval: true,
}
