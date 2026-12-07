"use client"

import { useInfiniteQuery, useMutation, useQueryClient, type InfiniteData } from "@tanstack/react-query"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { api } from "@/lib/api/client"
import { errorMessage } from "@/lib/api/errors"
import { createResource } from "@/lib/api/resource"
import { useAuthStore } from "@/stores/auth-store"
import type { Paginated } from "@/types/api"
import type { ChatMessage, Conversation, FileRef } from "@/types/domain"

export const conversations = createResource<Conversation>("conversations", "/company/conversations")

export const messagesKey = (conversationId: string) => ["conversations", conversationId, "messages"] as const

/** Messages load newest-first in pages; UI reverses for display. */
export function useMessages(conversationId?: string) {
  return useInfiniteQuery({
    queryKey: messagesKey(conversationId ?? ""),
    queryFn: ({ pageParam }) => api.list<ChatMessage>(`/company/conversations/${conversationId}/messages`, { before: pageParam, limit: 30 }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => (last.items.length < 30 ? undefined : last.items[last.items.length - 1]?.createdAt),
    enabled: !!conversationId,
  })
}

export function appendMessage(qc: ReturnType<typeof useQueryClient>, conversationId: string, msg: ChatMessage, replaceId?: string) {
  qc.setQueryData<InfiniteData<Paginated<ChatMessage>>>(messagesKey(conversationId), (data) => {
    if (!data) return data
    const [first, ...rest] = data.pages
    const exists = first.items.some((m) => m.id === msg.id)
    const items = replaceId ? first.items.map((m) => (m.id === replaceId ? msg : m)) : exists ? first.items : [msg, ...first.items]
    return { ...data, pages: [{ ...first, items }, ...rest] }
  })
}

export function useSendMessage(conversationId: string) {
  const qc = useQueryClient()
  const user = useAuthStore((s) => s.user)
  return useMutation({
    mutationFn: (body: { text: string; attachments: FileRef[] }) =>
      api.post<ChatMessage>(`/company/conversations/${conversationId}/messages`, { text: body.text, attachmentIds: body.attachments.map((a) => a.id) }),
    // Optimistic append is safe here: the server echo replaces the temp message by id.
    onMutate: (body) => {
      const tempId = `temp-${Date.now()}`
      appendMessage(qc, conversationId, {
        id: tempId, conversationId, text: body.text, attachments: body.attachments, createdAt: new Date().toISOString(), pending: true,
        sender: { id: user?.id ?? "", name: user?.name ?? "You", side: "seller" },
      })
      return { tempId }
    },
    onSuccess: (msg, _v, ctx) => {
      appendMessage(qc, conversationId, msg, ctx?.tempId)
      qc.invalidateQueries({ queryKey: ["conversations", "list"] })
    },
    onError: (err, _v, ctx) => {
      toast.error(errorMessage(err))
      qc.setQueryData<InfiniteData<Paginated<ChatMessage>>>(messagesKey(conversationId), (data) =>
        data && { ...data, pages: data.pages.map((p) => ({ ...p, items: p.items.filter((m) => m.id !== ctx?.tempId) })) },
      )
    },
  })
}

export function useMarkConversationRead() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => api.post(`/company/conversations/${id}/read`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["conversations", "list"] }),
  })
}

/** Opens (or creates) a conversation with a buyer, optionally tied to an order/RFQ. */
export function useStartConversation() {
  const router = useRouter()
  return useMutation({
    mutationFn: (body: { type: Conversation["type"]; participantId: string; referenceId?: string; subject?: string }) => api.post<Conversation>("/company/conversations", body),
    onSuccess: (c) => router.push(`/messages?c=${c.id}`),
    onError: (e) => toast.error(errorMessage(e)),
  })
}
