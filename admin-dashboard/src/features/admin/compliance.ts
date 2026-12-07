"use client"

import { api } from "@/lib/api/client"
import { createResource, useApiMutation, useApiQuery } from "@/lib/api/resource"
import type { ComplianceSummary, RegulatoryRule, SuspiciousTransaction } from "@/types/domain"

export const useComplianceSummary = () => useApiQuery<ComplianceSummary>(["compliance", "summary"], "/admin/compliance/summary")
export const suspicious = createResource<SuspiciousTransaction>("compliance-suspicious", "/admin/compliance/suspicious")
export const rules = createResource<RegulatoryRule>("compliance-rules", "/admin/compliance/rules")
export const useRuleVersions = (id?: string) => useApiQuery<RegulatoryRule[]>(["compliance-rules", id, "versions"], `/admin/compliance/rules/${id}/versions`, undefined, { enabled: !!id })

/** Saving never edits a rule in place: the API stores a new version effective from `effectiveFrom`. */
export function useSaveRule() {
  return useApiMutation((b: { id: string; config: Record<string, unknown>; effectiveFrom: string; reason: string; active: boolean }) => api.post<RegulatoryRule>(`/admin/compliance/rules/${b.id}/versions`, b), {
    success: "New rule version saved",
    invalidate: ["compliance-rules", "compliance"],
  })
}

export interface ComplianceNotice { id: string; subject: string; body: string; audience: { kind: "orgs" | "all_sellers" | "all_buyers" | "buyer_types"; orgIds?: string[]; buyerTypes?: string[] }; requiresAcknowledgement: boolean; sentAt: string; recipients: number; acknowledged: number; createdBy: { name: string } }
export const notices = createResource<ComplianceNotice>("compliance-notices", "/admin/compliance/notices")
