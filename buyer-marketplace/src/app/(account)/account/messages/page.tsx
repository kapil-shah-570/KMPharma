"use client"

import { Suspense, useState } from "react"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { ArrowLeft, MessageSquare, Search } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { EmptyState, ErrorState } from "@/components/common/states"
import { conversations } from "@/features/messages/api"
import { ChatPanel } from "@/features/messages/chat-panel"
import { useDebounce } from "@/hooks/use-debounce"
import { ago } from "@/lib/format"
import { cn } from "@/lib/utils"

function Messages() {
  const sp = useSearchParams()
  const router = useRouter()
  const pathname = usePathname()
  const active = sp.get("c")
  const [type, setType] = useState("all")
  const [search, setSearch] = useState("")
  const s = useDebounce(search)
  const list = conversations.useList({ type, search: s, limit: 50, sort: "-updatedAt" }, { refetchInterval: 60_000 })
  const current = conversations.useOne(active ?? undefined)
  const select = (id: string | null) => router.replace(id ? `${pathname}?c=${id}` : pathname)

  return (
    <Card className="grid grid-cols-1 h-[calc(100vh-8.5rem)] min-h-[480px] gap-0 overflow-hidden p-0 md:grid-cols-[320px_1fr]">
      <aside className={cn("flex min-h-0 flex-col border-r", active && "hidden md:flex")}>
        <div className="space-y-3 border-b p-3">
          <h1 className="text-lg font-semibold">Messages</h1>
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input className="pl-8" placeholder="Search conversations…" aria-label="Search conversations" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <Tabs value={type} onValueChange={setType}>
            <TabsList className="w-full">
              <TabsTrigger value="all">All</TabsTrigger>
              <TabsTrigger value="supplier">Suppliers</TabsTrigger>
              <TabsTrigger value="order">Orders</TabsTrigger>
              <TabsTrigger value="rfq">RFQs</TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {list.isLoading && <div className="space-y-2 p-3">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-14" />)}</div>}
          {list.error && <ErrorState error={list.error} onRetry={() => list.refetch()} />}
          {list.data?.items.length === 0 && <EmptyState icon={MessageSquare} title="No conversations" description="Start a conversation from a product, supplier, order or RFQ page." />}
          <ul>
            {list.data?.items.map((c) => (
              <li key={c.id}>
                <button type="button" onClick={() => select(c.id)} className={cn("flex w-full gap-3 border-b px-3 py-3 text-left hover:bg-muted/50", active === c.id && "bg-accent")}>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className={cn("truncate text-sm", c.unreadCount ? "font-semibold" : "font-medium")}>{c.participant.name}</p>
                      <span className="shrink-0 text-[11px] text-muted-foreground">{ago(c.lastMessage?.createdAt ?? c.updatedAt)}</span>
                    </div>
                    <p className="truncate text-xs text-muted-foreground">{c.reference ? `${c.reference.number} · ` : ""}{c.lastMessage?.text ?? c.subject}</p>
                  </div>
                  {c.unreadCount > 0 && <span className="mt-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-[11px] font-semibold text-primary-foreground">{c.unreadCount}</span>}
                </button>
              </li>
            ))}
          </ul>
        </div>
      </aside>
      <section className={cn("flex min-h-0 flex-col", !active && "hidden md:flex")}>
        {active && (
          <Button variant="ghost" size="sm" className="m-2 self-start md:hidden" onClick={() => select(null)}><ArrowLeft /> Back</Button>
        )}
        {!active && <EmptyState icon={MessageSquare} title="Select a conversation" className="my-auto" />}
        {active && current.isLoading && <div className="p-4"><Skeleton className="h-10" /></div>}
        {active && current.error && <ErrorState error={current.error} onRetry={() => current.refetch()} />}
        {current.data && <ChatPanel key={current.data.id} conversation={current.data} />}
      </section>
    </Card>
  )
}

export default function MessagesPage() {
  return <Suspense><Messages /></Suspense>
}
