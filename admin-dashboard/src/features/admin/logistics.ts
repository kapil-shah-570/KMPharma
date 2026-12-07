import { api } from "@/lib/api/client"
import { createResource, useApiMutation, useApiQuery } from "@/lib/api/resource"
import type { AdminShipment, LogisticsPartner, Recall, RecallBuyer, SellerWarehouse, TemperatureExcursion } from "@/types/domain"

export const shipments = createResource<AdminShipment>("admin-shipments", "/admin/logistics/shipments")
export const excursions = createResource<TemperatureExcursion>("excursions", "/admin/logistics/excursions")
export const partners = createResource<LogisticsPartner>("logistics-partners", "/admin/logistics/partners")
export const warehouses = createResource<SellerWarehouse>("seller-warehouses", "/admin/logistics/warehouses")
export interface DeliveryPerformance { onTimeRate: number; avgTransitHours: number; failedRate: number; excursionRate: number; byPartner: { partner: string; shipments: number; onTimeRate: number; failedRate: number; excursionRate: number }[]; byProvince: { province: string; avgTransitHours: number; onTimeRate: number }[]; trend: { week: string; onTimeRate: number; shipments: number }[] }
export const usePerformance = (p: { from: string; to: string }) => useApiQuery<DeliveryPerformance>(["admin-shipments", "performance"], "/admin/logistics/performance", p)

export const recalls = createResource<Recall, { companyId: string; productId: string; batchNumbers: string[]; severity: Recall["severity"]; reason: string; quarantineInstructions: string }>("recalls", "/admin/recalls")
export const useRecallBuyers = (id: string, status?: string) => useApiQuery<RecallBuyer[]>(["recalls", id, "buyers", status], `/admin/recalls/${id}/buyers`, { status })
export function useRecallActions(id: string) {
  return {
    notify: useApiMutation((b: { buyerIds?: string[]; channels: string[] }) => api.post(`/admin/recalls/${id}/notify`, b), { success: "Recall notifications sent", invalidate: ["recalls"] }),
    report: useApiMutation((b: { authority: string; reference: string; submittedAt: string; fileId?: string }) => api.post(`/admin/recalls/${id}/regulatory-reports`, b), { success: "Regulatory report recorded", invalidate: ["recalls"] }),
    updateInstructions: useApiMutation((b: { quarantineInstructions: string }) => api.patch(`/admin/recalls/${id}`, b), { success: "Instructions updated and re-sent", invalidate: ["recalls"] }),
    close: useApiMutation((b: { summary: string }) => api.post(`/admin/recalls/${id}/close`, b), { success: "Recall closed", invalidate: ["recalls"] }),
  }
}
