import { createResource } from "@/lib/api/resource"
import type { Customer } from "@/types/domain"

export const customers = createResource<Customer>("customers", "/company/customers")

export interface CreditTermsInput {
  creditLimit: number
  creditDays: number
  status: "approved" | "suspended"
  notes?: string
}
