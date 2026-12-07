import { dateTime, humanize } from "@/lib/format"
import { cn } from "@/lib/utils"

export interface TimelineEntry {
  id: string
  title: string
  note?: string
  meta?: string
  createdAt: string
  tone?: "default" | "success" | "danger"
}

export function Timeline({ entries }: { entries: TimelineEntry[] }) {
  if (!entries.length) return <p className="text-sm text-muted-foreground">No activity yet.</p>
  return (
    <ol className="relative space-y-5 border-l pl-5">
      {entries.map((e) => (
        <li key={e.id} className="relative">
          <span className={cn("absolute -left-[25px] top-1 size-2.5 rounded-full ring-4 ring-background", e.tone === "success" ? "bg-emerald-500" : e.tone === "danger" ? "bg-destructive" : "bg-primary")} />
          <p className="text-sm font-medium">{humanize(e.title)}</p>
          {e.note && <p className="text-sm text-muted-foreground">{e.note}</p>}
          <p className="text-xs text-muted-foreground">{dateTime(e.createdAt)}{e.meta ? ` · ${e.meta}` : ""}</p>
        </li>
      ))}
    </ol>
  )
}
