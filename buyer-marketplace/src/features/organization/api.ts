"use client"

import { useQuery } from "@tanstack/react-query"
import { api } from "@/lib/api/client"
import { createResource, useApiMutation } from "@/lib/api/resource"
import { useAuthStore } from "@/stores/auth-store"
import type { ApprovalRule, Branch, BuyerOrganization, DeliveryAddress, LicenseDocument, NotificationPreferences } from "@/types/domain"

export const orgApi = {
  get: () => api.get<BuyerOrganization>("/buyer/organization"),
  update: (body: Partial<BuyerOrganization>) => api.patch<BuyerOrganization>("/buyer/organization", body),
  submitVerification: () => api.post<BuyerOrganization>("/buyer/organization/submit-verification"),
}

export function useOrganization() {
  const setOrganization = useAuthStore((s) => s.setOrganization)
  return useQuery({
    queryKey: ["organization"],
    queryFn: async () => {
      const org = await orgApi.get()
      setOrganization(org)
      return org
    },
  })
}

export function useUpdateOrganization() {
  const setOrganization = useAuthStore((s) => s.setOrganization)
  return useApiMutation(orgApi.update, { success: "Organization profile updated", invalidate: ["organization"], onSuccess: setOrganization })
}

export interface LicenseInput {
  type: LicenseDocument["type"]
  number: string
  issuedBy?: string
  issuedAt?: string
  expiresAt?: string
  branchId?: string
  fileId: string
}

export const licenses = createResource<LicenseDocument, LicenseInput>("licenses", "/buyer/organization/licenses")
export const branches = createResource<Branch>("branches", "/buyer/branches")
export const addresses = createResource<DeliveryAddress>("addresses", "/buyer/addresses")
export const approvalRules = createResource<ApprovalRule>("approval-rules", "/buyer/approval-rules")

export function useNotificationPrefs() {
  return useQuery({ queryKey: ["notification-prefs"], queryFn: () => api.get<NotificationPreferences>("/me/notification-preferences") })
}
export function useSaveNotificationPrefs() {
  return useApiMutation((body: NotificationPreferences) => api.put<NotificationPreferences>("/me/notification-preferences", body), {
    success: "Notification preferences saved",
    invalidate: ["notification-prefs"],
  })
}
