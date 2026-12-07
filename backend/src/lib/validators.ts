import { z } from "zod"
import { toMinor } from "./money.js"
import { isOid } from "./mongo.js"

export const zId = z.string().refine(isOid, "Invalid id")
export const zEmail = z.string().trim().toLowerCase().email().max(200)
export const zPhone = z.string().trim().regex(/^\+?[0-9\s-]{7,16}$/, "Invalid phone")
export const zPassword = z.string().min(10, "At least 10 characters").max(200)
  .regex(/[A-Z]/, "Include an uppercase letter").regex(/[a-z]/, "Include a lowercase letter").regex(/[0-9]/, "Include a number").regex(/[^A-Za-z0-9]/, "Include a symbol")
/** Major-unit money input → integer minor units. */
export const zMoney = z.number().finite().min(0).max(1e10).transform(toMinor)
export const zDate = z.string().regex(/^\d{4}-\d{2}-\d{2}/, "Invalid date").transform((s) => new Date(s))
export const zText = (max = 2000) => z.string().trim().max(max)
export const zReason = z.object({ reason: z.string().trim().min(3, "Provide a reason").max(2000) })
export const zAddress = z.object({
  line1: z.string().trim().min(3).max(200), line2: z.string().trim().max(200).optional(), country: z.string().trim().min(2).max(60),
  province: z.string().trim().min(2).max(60), district: z.string().trim().min(2).max(60), city: z.string().trim().min(2).max(60), postalCode: z.string().trim().max(20).optional(),
})
export const zIdList = z.array(zId).max(50)
