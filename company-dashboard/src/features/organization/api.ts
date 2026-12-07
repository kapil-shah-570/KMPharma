"use client"

import { useQuery } from "@tanstack/react-query"
import { api } from "@/lib/api/client"
import { createResource, useApiMutation } from "@/lib/api/resource"
import { useAuthStore } from "@/stores/auth-store"
import type { ApiKey, Branch, FileRef, LicenseDocument, NotificationPreferences, Organization, PayoutAccount, Webhook } from "@/types/domain"

export const orgApi = {
  get: () => api.get<Organization>("/organization"),
  update: (body: Partial<Organization>) => api.patch<Organization>("/organization", body),
  setLogo: (fileId: string) => api.post<Organization>("/organization/logo", { fileId }),
  submitVerification: () => api.post<Organization>("/organization/submit-verification"),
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
  return useApiMutation(orgApi.update, { success: "Company profile updated", invalidate: ["organization"], onSuccess: setOrganization })
}

export interface LicenseInput {
  type: LicenseDocument["type"]
  number: string
  issuedBy?: string
  issuedAt?: string
  expiresAt?: string
  fileId: string
}

export const licenses = createResource<LicenseDocument, LicenseInput>("licenses", "/organization/licenses")
export const branches = createResource<Branch>("branches", "/organization/branches")
export const apiKeys = createResource<ApiKey, { name: string; scopes: string[]; expiresAt?: string }>("api-keys", "/organization/api-keys")
export const webhooks = createResource<Webhook, { url: string; events: string[]; active: boolean }>("webhooks", "/organization/webhooks")

export function usePayoutAccount() {
  return useQuery({ queryKey: ["payout-account"], queryFn: () => api.get<PayoutAccount | null>("/organization/payout-account") })
}
export function useSavePayoutAccount() {
  return useApiMutation(
    (body: { bankName: string; accountName: string; accountNumber: string; branch: string; swiftCode?: string }) => api.put<PayoutAccount>("/organization/payout-account", body),
    { success: "Payout account saved. It will be re-verified before the next settlement.", invalidate: ["payout-account"] },
  )
}

export function useNotificationPrefs() {
  return useQuery({ queryKey: ["notification-prefs"], queryFn: () => api.get<NotificationPreferences>("/me/notification-preferences") })
}
export function useSaveNotificationPrefs() {
  return useApiMutation((body: NotificationPreferences) => api.put<NotificationPreferences>("/me/notification-preferences", body), {
    success: "Notification preferences saved",
    invalidate: ["notification-prefs"],
  })
}

export type { FileRef }
