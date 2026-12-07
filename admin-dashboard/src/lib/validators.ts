import { z } from "zod"

export const passwordSchema = z
  .string()
  .min(12, "At least 12 characters")
  .regex(/[A-Z]/, "Include an uppercase letter")
  .regex(/[a-z]/, "Include a lowercase letter")
  .regex(/[0-9]/, "Include a number")
  .regex(/[^A-Za-z0-9]/, "Include a symbol")

export const phoneSchema = z.string().regex(/^\+?[0-9\s-]{7,16}$/, "Enter a valid phone number")
export const emailSchema = z.email("Enter a valid email")
export const optionalUrl = z.union([z.literal(""), z.url("Enter a valid URL")]).optional()
export const money = z.number({ error: "Required" }).min(0, "Must be 0 or more")
export const positiveInt = z.number({ error: "Required" }).int("Whole number").min(1, "At least 1")
export const nonNegInt = z.number({ error: "Required" }).int("Whole number").min(0, "Must be 0 or more")

export const addressSchema = z.object({
  line1: z.string().min(3, "Required"),
  line2: z.string().optional(),
  country: z.string().min(2, "Required"),
  province: z.string().min(2, "Required"),
  district: z.string().min(2, "Required"),
  city: z.string().min(2, "Required"),
  postalCode: z.string().optional(),
})
