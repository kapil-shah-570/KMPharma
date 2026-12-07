import { api } from "@/lib/api/client"
import { createResource, useApiMutation } from "@/lib/api/resource"
import type { SupportTicket } from "@/types/domain"

export const tickets = createResource<SupportTicket, { subject: string; category: SupportTicket["category"]; priority: SupportTicket["priority"]; message: string; attachmentIds: string[]; reference?: string }>(
  "support-tickets",
  "/buyer/support/tickets",
)

export function useReplyTicket(id: string) {
  return useApiMutation((body: { message: string; attachmentIds: string[] }) => api.post(`/buyer/support/tickets/${id}/messages`, body), {
    success: "Reply sent",
    invalidate: ["support-tickets"],
  })
}
