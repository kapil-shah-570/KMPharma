"use client"

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { api } from "@/lib/api/client"
import type { AppNotification } from "@/types/domain"

export function useNotifications(params: { page?: number; limit?: number; unread?: boolean } = { limit: 15 }) {
  return useQuery({
    queryKey: ["notifications", params],
    queryFn: () => api.list<AppNotification>("/notifications", params),
  })
}

export function useUnreadCount() {
  return useQuery({
    queryKey: ["notifications", "unread-count"],
    queryFn: () => api.get<{ count: number }>("/notifications/unread-count"),
    refetchInterval: 120_000,
  })
}

export function useMarkRead() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string | "all") => (id === "all" ? api.post("/notifications/read-all") : api.post(`/notifications/${id}/read`)),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["notifications"] }),
  })
}
