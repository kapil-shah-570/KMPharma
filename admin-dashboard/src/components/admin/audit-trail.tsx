"use client"

import { ShieldCheck } from "lucide-react"
import { Skeleton } from "@/components/ui/skeleton"
import { EmptyState, ErrorState } from "@/components/common/states"
import { useEntityAudit } from "@/features/admin/shared"
import { dateTime, humanize } from "@/lib/format"

const fmt = (v: unknown) => (v === null || v === undefined || v === "" ? "—" : typeof v === "object" ? JSON.stringify(v) : String(v))

/** Read-only, append-only audit history for one entity. */
export function AuditTrail({ type, id }: { type: string; id: string }) {
  const q = useEntityAudit(type, id)
  if (q.isLoading) return <Skeleton className="h-40" />
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />
  if (!q.data?.length) return <EmptyState title="No recorded actions yet" />
  return (
    <ol className="relative space-y-4 border-l pl-5">
      {q.data.map((e) => (
        <li key={e.id} className="relative text-sm">
          <span className="absolute -left-[25px] top-1 size-2.5 rounded-full bg-primary ring-4 ring-background" />
          <p className="font-medium">{humanize(e.action)} <span className="font-normal text-muted-foreground">by {e.actor.name}{e.actor.role ? ` (${humanize(e.actor.role)})` : ""}</span>{e.stepUp && <ShieldCheck className="ml-1 inline size-3.5 text-emerald-600" aria-label="MFA verified" />}</p>
          {e.reason && <p className="text-muted-foreground">“{e.reason}”</p>}
          {e.changes?.length ? <ul className="mt-1 space-y-0.5 text-xs">{e.changes.map((c) => <li key={c.field}><span className="font-mono">{c.field}</span>: <span className="text-muted-foreground line-through">{fmt(c.from)}</span> → <b>{fmt(c.to)}</b></li>)}</ul> : null}
          <p className="text-xs text-muted-foreground">{dateTime(e.createdAt)}{e.ip ? ` · ${e.ip}` : ""} · #{e.seq} <span className="font-mono">{e.hash.slice(0, 10)}</span></p>
        </li>
      ))}
    </ol>
  )
}
