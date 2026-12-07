import { api } from "@/lib/api/client"
import { createResource, useApiQuery } from "@/lib/api/resource"
import type { AdminRoleDef, AdminUser, LoginEvent, PlatformSettings } from "@/types/domain"

export const admins = createResource<AdminUser, { name: string; email: string; roleId: string }>("admins", "/admin/admins")
export const roles = createResource<AdminRoleDef, { name: string; description?: string; permissions: string[] }>("admin-roles", "/admin/admins/roles")
export const loginEvents = createResource<LoginEvent>("login-events", "/admin/admins/login-events")

export const useSettings = () => useApiQuery<PlatformSettings>(["settings"], "/admin/settings")
export const saveSettingsSection = <K extends keyof PlatformSettings>(section: K, body: PlatformSettings[K] & { reason: string }) => api.put<PlatformSettings>(`/admin/settings/${section}`, body)
