"use client"

import { safeHref } from "@/lib/safe-url"
import { useEffect, useMemo, useRef, useState } from "react"
import { useQueryClient } from "@tanstack/react-query"
import Link from "next/link"
import { Check, CheckCheck, Loader2, Paperclip, Send, X } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { ErrorState } from "@/components/common/states"
import { api } from "@/lib/api/client"
import { errorMessage } from "@/lib/api/errors"
import { getSocket, SOCKET_EVENTS } from "@/lib/socket"
import { dateTime, fileSize } from "@/lib/format"
import { cn } from "@/lib/utils"
import { useAuthStore } from "@/stores/auth-store"
import type { ChatMessage, Conversation, FileRef } from "@/types/domain"
import { appendMessage, useMarkConversationRead, useMessages, useSendMessage } from "./api"

export function ChatPanel({ conversation }: { conversation: Conversation }) {
  const id = conversation.id
  const q = useMessages(id)
  const send = useSendMessage(id)
  const markRead = useMarkConversationRead()
  const qc = useQueryClient()
  const me = useAuthStore((s) => s.user)
  const [text, setText] = useState("")
  const [files, setFiles] = useState<FileRef[]>([])
  const [uploading, setUploading] = useState(false)
  const [typing, setTyping] = useState<string | null>(null)
  const bottomRef = useRef<HTMLDivElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const lastTypingEmit = useRef(0)

  const messages = useMemo(() => (q.data?.pages.flatMap((p) => p.items) ?? []).slice().reverse(), [q.data])

  // Join room, receive live messages + typing indicators
  useEffect(() => {
    const socket = getSocket()
    socket.emit(SOCKET_EVENTS.joinConversation, { conversationId: id })
    const onMsg = (m: ChatMessage) => {
      if (m.conversationId !== id) return
      appendMessage(qc, id, m)
      if (m.sender.id !== me?.id) markRead.mutate(id)
    }
    let t: ReturnType<typeof setTimeout>
    const onTyping = (p: { conversationId: string; name: string; userId: string }) => {
      if (p.conversationId !== id || p.userId === me?.id) return
      setTyping(p.name)
      clearTimeout(t)
      t = setTimeout(() => setTyping(null), 3000)
    }
    socket.on(SOCKET_EVENTS.messageNew, onMsg)
    socket.on(SOCKET_EVENTS.typing, onTyping)
    markRead.mutate(id)
    return () => {
      socket.emit(SOCKET_EVENTS.leaveConversation, { conversationId: id })
      socket.off(SOCKET_EVENTS.messageNew, onMsg)
      socket.off(SOCKET_EVENTS.typing, onTyping)
      clearTimeout(t)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" })
  }, [messages.length])

  async function upload(list: FileList | null) {
    if (!list?.length) return
    const form = new FormData()
    Array.from(list).forEach((f) => form.append("files", f))
    form.append("purpose", "attachment")
    setUploading(true)
    try {
      const up = await api.upload<FileRef[]>("/uploads", form)
      setFiles((f) => [...f, ...up])
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setUploading(false)
      if (fileRef.current) fileRef.current.value = ""
    }
  }

  function submit(e?: React.FormEvent) {
    e?.preventDefault()
    if (!text.trim() && !files.length) return
    send.mutate({ text: text.trim(), attachments: files })
    setText("")
    setFiles([])
  }

  function onType(v: string) {
    setText(v)
    const now = Date.now()
    if (now - lastTypingEmit.current > 2000) {
      lastTypingEmit.current = now
      getSocket().emit(SOCKET_EVENTS.typing, { conversationId: id })
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center justify-between border-b px-4 py-3">
        <div className="min-w-0">
          <p className="truncate font-medium">{conversation.participant.name}</p>
          <p className="truncate text-xs text-muted-foreground">
            {conversation.subject}
            {conversation.reference && (
              <> · <Link className="text-primary hover:underline" href={`/account/${conversation.reference.type === "order" ? "orders" : "rfqs"}/${conversation.reference.id}`}>{conversation.reference.number}</Link></>
            )}
          </p>
        </div>
      </div>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4" aria-live="polite">
        {q.hasNextPage && (
          <div className="text-center">
            <Button variant="ghost" size="sm" onClick={() => q.fetchNextPage()} disabled={q.isFetchingNextPage}>{q.isFetchingNextPage && <Loader2 className="animate-spin" />} Load earlier messages</Button>
          </div>
        )}
        {q.isLoading && <div className="flex justify-center py-8"><Loader2 className="animate-spin text-muted-foreground" /></div>}
        {q.error && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
        {messages.map((m) => {
          const mine = m.sender.side === "buyer"
          return (
            <div key={m.id} className={cn("flex", mine ? "justify-end" : "justify-start")}>
              <div className={cn("max-w-[80%] rounded-2xl px-3.5 py-2 text-sm", mine ? "rounded-br-sm bg-primary text-primary-foreground" : "rounded-bl-sm bg-muted", m.pending && "opacity-60")}>
                {!mine && <p className="mb-0.5 text-xs font-medium opacity-70">{m.sender.name}</p>}
                {m.text && <p className="whitespace-pre-wrap break-words">{m.text}</p>}
                {m.attachments.map((a) => (
                  <a key={a.id} href={safeHref(a.url) ?? "#"} target="_blank" rel="noreferrer" className={cn("mt-1 flex items-center gap-1.5 rounded-md px-2 py-1 text-xs underline-offset-2 hover:underline", mine ? "bg-white/15" : "bg-background")}>
                    <Paperclip className="size-3" /> {a.name} ({fileSize(a.size)})
                  </a>
                ))}
                <p className={cn("mt-1 flex items-center justify-end gap-1 text-[10px]", mine ? "text-primary-foreground/70" : "text-muted-foreground")}>
                  {dateTime(m.createdAt)}
                  {mine && !m.pending && (m.readAt ? <CheckCheck className="size-3" aria-label="Read" /> : <Check className="size-3" aria-label="Sent" />)}
                </p>
              </div>
            </div>
          )
        })}
        {typing && <p className="text-xs italic text-muted-foreground">{typing} is typing…</p>}
        <div ref={bottomRef} />
      </div>
      <form onSubmit={submit} className="border-t p-3">
        {files.length > 0 && (
          <div className="mb-2 flex flex-wrap gap-1.5">
            {files.map((f) => (
              <span key={f.id} className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs">
                {f.name}
                <button type="button" aria-label={`Remove ${f.name}`} onClick={() => setFiles((x) => x.filter((y) => y.id !== f.id))}><X className="size-3" /></button>
              </span>
            ))}
          </div>
        )}
        <div className="flex items-end gap-2">
          <input ref={fileRef} type="file" hidden multiple onChange={(e) => upload(e.target.files)} />
          <Button type="button" variant="ghost" size="icon" aria-label="Attach files" disabled={uploading} onClick={() => fileRef.current?.click()}>
            {uploading ? <Loader2 className="animate-spin" /> : <Paperclip />}
          </Button>
          <Textarea
            value={text}
            onChange={(e) => onType(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); submit() } }}
            rows={1}
            placeholder="Write a message… (Shift+Enter for new line)"
            aria-label="Message"
            className="max-h-40 min-h-10 resize-none"
          />
          <Button type="submit" size="icon" aria-label="Send" disabled={!text.trim() && !files.length}><Send /></Button>
        </div>
      </form>
    </div>
  )
}
