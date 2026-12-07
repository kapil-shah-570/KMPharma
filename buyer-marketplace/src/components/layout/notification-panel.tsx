"use client"

import { safeHref } from "@/lib/safe-url"
import Link from "next/link"
import { Bell, CheckCheck } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Skeleton } from "@/components/ui/skeleton"
import { EmptyState, ErrorState } from "@/components/common/states"
import { useMarkRead, useNotifications, useUnreadCount } from "@/features/notifications/api"
import { ago } from "@/lib/format"
import { cn } from "@/lib/utils"

export function NotificationPanel() {
  const unread = useUnreadCount()
  const list = useNotifications({ limit: 15 })
  const markRead = useMarkRead()
  const count = unread.data?.count ?? 0

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" className="relative" aria-label={`Notifications${count ? `, ${count} unread` : ""}`}>
          <Bell />
          {count > 0 && (
            <span className="absolute right-1 top-1 flex min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-semibold leading-4 text-white">
              {count > 99 ? "99+" : count}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(380px,calc(100vw-2rem))] p-0">
        <div className="flex items-center justify-between border-b px-4 py-3">
          <p className="font-semibold">Notifications</p>
          <Button variant="ghost" size="sm" disabled={!count || markRead.isPending} onClick={() => markRead.mutate("all")}>
            <CheckCheck /> Mark all read
          </Button>
        </div>
        <ScrollArea className="max-h-[420px]">
          {list.isLoading && <div className="space-y-2 p-4">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-12" />)}</div>}
          {list.error && <ErrorState error={list.error} onRetry={() => list.refetch()} />}
          {list.data && list.data.items.length === 0 && <EmptyState icon={Bell} title="You're all caught up" />}
          <ul>
            {list.data?.items.map((n) => {
              const content = (
                <div className={cn("flex gap-3 border-b px-4 py-3 text-sm hover:bg-muted/50", !n.read && "bg-accent/40")}>
                  <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", n.read ? "bg-transparent" : "bg-primary")} />
                  <div className="min-w-0">
                    <p className="font-medium">{n.title}</p>
                    <p className="line-clamp-2 text-muted-foreground">{n.body}</p>
                    <p className="mt-1 text-xs text-muted-foreground">{ago(n.createdAt)}</p>
                  </div>
                </div>
              )
              return (
                <li key={n.id} onClick={() => !n.read && markRead.mutate(n.id)}>
                  {n.link ? <Link href={safeHref(n.link) ?? "#"}>{content}</Link> : content}
                </li>
              )
            })}
          </ul>
        </ScrollArea>
        <div className="p-2">
          <Button asChild variant="ghost" size="sm" className="w-full">
            <Link href="/account/settings/notifications">Notification settings</Link>
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}
