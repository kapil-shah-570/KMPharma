"use client"

import { api } from "@/lib/api/client"
import { createResource, useApiMutation, useApiQuery } from "@/lib/api/resource"
import type { AuditEntry, LicenseDocument, RiskFlag } from "@/types/domain"

/** Short-lived signed URL; every view is audit-logged server-side. */
export const getDocumentUrl = (fileId: string) => api.get<{ url: string; expiresAt: string; watermark?: string }>(`/admin/documents/${fileId}/view`)

export const audit = createResource<AuditEntry>("audit", "/admin/audit")
export const useEntityAudit = (type: string, id: string) => useApiQuery<AuditEntry[]>(["audit", type, id], "/admin/audit/entity", { type, id })
export const useAuditChain = () => useApiQuery<{ intact: boolean; checkedThrough: number; firstBrokenSeq?: number; checkedAt: string }>(["audit", "chain"], "/admin/audit/verify")

export const licenses = createResource<LicenseDocument>("licenses", "/admin/licenses")

export interface VerifyLicenseInput { method: "registry_lookup" | "issuer_confirmation" | "manual_inspection"; reference: string; confirmedExpiry?: string; notes?: string }

export function useLicenseDecision() {
  const inv = ["companies", "buyers", "compliance", "verification-queue"]
  return {
    verify: licenses.useAction<VerifyLicenseInput>("verify", { success: "License verified", invalidate: inv }),
    reject: licenses.useAction<{ reason: string }>("reject", { success: "License rejected", invalidate: inv }),
  }
}

export function useRiskFlags(orgType: "companies" | "buyers", orgId: string) {
  const base = `/admin/${orgType}/${orgId}/risk-flags`
  return {
    add: useApiMutation((b: { severity: RiskFlag["severity"]; type: string; description: string }) => api.post(base, b), { success: "Risk flag added", invalidate: [orgType] }),
    resolve: useApiMutation((b: { flagId: string; resolution: string }) => api.post(`${base}/${b.flagId}/resolve`, { resolution: b.resolution }), { success: "Flag resolved", invalidate: [orgType] }),
  }
}
