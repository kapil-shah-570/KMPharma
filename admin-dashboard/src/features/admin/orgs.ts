"use client"

import { api } from "@/lib/api/client"
import { createResource, useApiMutation, useApiQuery } from "@/lib/api/resource"
import type { AdminUser, Buyer, Company, Eligibility } from "@/types/domain"

export const companies = createResource<Company>("companies", "/admin/companies")
export const buyers = createResource<Buyer>("buyers", "/admin/buyers")

type OrgKind = "companies" | "buyers"
/** Every decision requires a reason and is written to the audit log; suspend/reactivate also require step-up MFA (server-enforced). */
export function useOrgDecisions(kind: OrgKind) {
  const r = kind === "companies" ? companies : buyers
  const inv = ["verification-queue", "analytics", "compliance"]
  return {
    approve: r.useAction<{ notes?: string }>("approve", { success: "Approved. The organization has been notified.", invalidate: inv }),
    reject: r.useAction<{ reason: string }>("reject", { success: "Application rejected", invalidate: inv }),
    requestDocuments: r.useAction<{ documents: string[]; message: string }>("request-documents", { success: "Document request sent", invalidate: inv }),
    suspend: r.useAction<{ reason: string }>("suspend", { success: "Suspended. Active sessions were revoked.", invalidate: inv }),
    reactivate: r.useAction<{ reason: string }>("reactivate", { success: "Reactivated", invalidate: inv }),
  }
}

export const useOrgEmployees = (kind: OrgKind, id: string) => useApiQuery<(AdminUser & { lastLoginAt?: string })[]>([kind, id, "employees"], `/admin/${kind}/${id}/employees`)

export interface Performance { monthly: { month: string; gmv: number; orders: number; cancellations: number }[]; fulfilmentRate: number; onTimeRate: number; cancellationRate: number; disputeRate: number; avgRating?: number }
export const useCompanyPerformance = (id: string) => useApiQuery<Performance>(["companies", id, "performance"], `/admin/companies/${id}/performance`)

export function useBuyerControls(id: string) {
  return {
    eligibility: useApiMutation((b: { overrides: Partial<Eligibility>; reason: string }) => api.put(`/admin/buyers/${id}/eligibility`, b), { success: "Purchase permissions updated", invalidate: ["buyers"] }),
    limits: useApiMutation((b: { limits: Buyer["purchaseLimits"]; reason: string }) => api.put(`/admin/buyers/${id}/limits`, b), { success: "Purchase limits updated", invalidate: ["buyers"] }),
    branch: useApiMutation((b: { branchId: string; action: "approve" | "suspend" | "reactivate"; reason: string }) => api.post(`/admin/buyers/${id}/branches/${b.branchId}/${b.action}`, { reason: b.reason }), { success: "Branch updated", invalidate: ["buyers"] }),
  }
}
