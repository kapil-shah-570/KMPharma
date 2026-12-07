import { createResource } from "@/lib/api/resource"
import type { Employee, Role } from "@/types/domain"

export interface InviteInput {
  name: string
  email: string
  role: Role
  permissions: string[]
  warehouseIds: string[]
}

export const employees = createResource<Employee, InviteInput, { role?: Role; permissions?: string[]; warehouseIds?: string[] }>("employees", "/company/employees")
