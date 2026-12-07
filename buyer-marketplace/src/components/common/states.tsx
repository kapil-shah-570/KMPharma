import { AlertTriangle, Inbox, Loader2, RefreshCw } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { errorMessage } from "@/lib/api/errors"
import { cn } from "@/lib/utils"

export function EmptyState({
  icon: Icon = Inbox,
  title,
  description,
  action,
  className,
}: {
  icon?: React.ComponentType<{ className?: string }>
  title: string
  description?: string
  action?: React.ReactNode
  className?: string
}) {
  return (
    <div className={cn("flex flex-col items-center justify-center gap-2 px-6 py-14 text-center", className)}>
      <div className="relative mb-2">
        <span aria-hidden className="absolute inset-0 -m-3 rounded-full bg-brand-50 dark:bg-accent/40" />
        <span className="relative flex size-12 items-center justify-center rounded-full bg-card text-highlight shadow-[var(--shadow-card)] ring-1 ring-brand-100 dark:ring-border">
          <Icon className="size-5" />
        </span>
      </div>
      <p className="font-semibold text-foreground">{title}</p>
      {description && <p className="max-w-sm text-sm text-muted-foreground">{description}</p>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  )
}

export function ErrorState({ error, onRetry, className }: { error: unknown; onRetry?: () => void; className?: string }) {
  return (
    <div role="alert" className={cn("flex flex-col items-center justify-center gap-2 px-6 py-12 text-center", className)}>
      <div className="mb-2 flex size-12 items-center justify-center rounded-full bg-red-50 text-destructive ring-1 ring-red-100 dark:bg-red-500/10 dark:ring-red-500/20">
        <AlertTriangle className="size-5" />
      </div>
      <p className="font-semibold text-foreground">Couldn&apos;t load this</p>
      <p className="max-w-md text-sm text-muted-foreground">{errorMessage(error)}</p>
      {onRetry && (
        <Button variant="outline" size="sm" className="mt-3" onClick={onRetry}>
          <RefreshCw /> Try again
        </Button>
      )}
    </div>
  )
}

export function PageSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading">
      <Skeleton className="h-8 w-56" />
      <Skeleton className="h-4 w-80 max-w-full" />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-24" />
        ))}
      </div>
      {Array.from({ length: rows }).map((_, i) => (
        <Skeleton key={i} className="h-10" />
      ))}
    </div>
  )
}

export function FullScreenLoader({ label = "Loading…" }: { label?: string }) {
  return (
    <div className="app-canvas flex min-h-[60vh] flex-1 flex-col items-center justify-center gap-3 text-sm text-muted-foreground" aria-busy="true">
      <span className="flex size-12 items-center justify-center rounded-2xl brand-gradient text-white shadow-[var(--shadow-raised)]">
        <Loader2 className="size-5 animate-spin" />
      </span>
      {label}
    </div>
  )
}

/** Shaped like a detail page: title + status + actions, then main cards (items) and a side summary card. */
export function DetailSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-2">
          <Skeleton className="h-8 w-64 max-w-full" />
          <div className="flex gap-2"><Skeleton className="h-5 w-20 rounded-full" /><Skeleton className="h-5 w-28 rounded-full" /></div>
        </div>
        <div className="flex gap-2"><Skeleton className="h-9 w-24" /><Skeleton className="h-9 w-28" /></div>
      </div>
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <div className="space-y-3 rounded-xl border p-5">
            <Skeleton className="h-5 w-40" />
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="flex items-center gap-3"><Skeleton className="size-10 shrink-0 rounded-md" /><Skeleton className="h-4 flex-1" /><Skeleton className="h-4 w-20" /></div>
            ))}
          </div>
          <div className="space-y-3 rounded-xl border p-5">
            <Skeleton className="h-5 w-32" />
            {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-4 w-full" />)}
          </div>
        </div>
        <div className="space-y-3 rounded-xl border p-5">
          <Skeleton className="h-5 w-28" />
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="flex justify-between"><Skeleton className="h-4 w-24" /><Skeleton className="h-4 w-16" /></div>
          ))}
        </div>
      </div>
    </div>
  )
}

/** Shaped like an edit form: title, then labelled fields in a card and the action bar. */
export function FormSkeleton({ fields = 6 }: { fields?: number }) {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading">
      <Skeleton className="h-8 w-56" />
      <div className="grid gap-5 rounded-xl border p-5 sm:grid-cols-2">
        {Array.from({ length: fields }).map((_, i) => (
          <div key={i} className="space-y-2"><Skeleton className="h-4 w-28" /><Skeleton className="h-9 w-full" /></div>
        ))}
      </div>
      <div className="flex justify-end gap-2"><Skeleton className="h-9 w-24" /><Skeleton className="h-9 w-28" /></div>
    </div>
  )
}

/** Renders loading / error / children for a query. */
export function QueryBoundary<T>({
  query,
  children,
  skeleton,
}: {
  query: { data: T | undefined; isLoading: boolean; isPending?: boolean; error: unknown; refetch: () => unknown }
  children: (data: T) => React.ReactNode
  skeleton?: React.ReactNode
}) {
  // isPending also covers queries paused while auth bootstraps (isLoading is false for those in TanStack v5).
  if (query.isLoading || (query.isPending && query.data === undefined && !query.error)) return <>{skeleton ?? <DetailSkeleton />}</>
  if (query.error) return <ErrorState error={query.error} onRetry={() => query.refetch()} />
  if (query.data === undefined) return null
  return <>{children(query.data)}</>
}
