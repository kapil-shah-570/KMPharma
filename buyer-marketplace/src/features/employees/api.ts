import { createResource } from "@/lib/api/resource"
import type { Employee, BuyerRole as Role } from "@/types/domain"

export interface InviteInput {
  name: string
  email: string
  role: Role
  permissions: string[]
  branchIds: string[]
}

export const employees = createResource<Employee, InviteInput, { role?: Role; permissions?: string[]; branchIds?: string[] }>("employees", "/buyer/employees")
