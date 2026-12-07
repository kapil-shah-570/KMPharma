import { memo } from "react"
import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react"
import Link from "next/link"
import { Card } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { cn } from "@/lib/utils"

type Tone = "default" | "warning" | "danger" | "success"

const ICON_TONE: Record<Tone, string> = {
  default: "bg-brand-50 text-highlight ring-brand-100 dark:bg-accent dark:ring-border",
  warning: "bg-amber-50 text-amber-700 ring-amber-200 dark:bg-amber-500/10 dark:text-amber-300 dark:ring-amber-500/20",
  danger: "bg-red-50 text-red-700 ring-red-200 dark:bg-red-500/10 dark:text-red-300 dark:ring-red-500/20",
  success: "bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-300 dark:ring-emerald-500/20",
}
const BAR_TONE: Record<Tone, string> = { default: "bg-highlight", warning: "bg-amber-500", danger: "bg-red-500", success: "bg-emerald-500" }

/** KPI tile. Memoized: dashboards render many of these and their props rarely change. */
export const StatCard = memo(function StatCard({
  label,
  value,
  change,
  icon: Icon,
  tone = "default",
  href,
  loading,
  hint,
}: {
  label: string
  value: React.ReactNode
  change?: number | null
  icon?: React.ComponentType<{ className?: string }>
  tone?: Tone
  href?: string
  loading?: boolean
  hint?: string
}) {
  const up = typeof change === "number" && change > 0
  const down = typeof change === "number" && change < 0
  const body = (
    <Card className={cn("group relative gap-0 overflow-hidden p-4 transition-[box-shadow,border-color,transform] duration-200", href && "hover:-translate-y-0.5 hover:border-highlight/40 hover:shadow-[var(--shadow-raised)]")}>
      <span aria-hidden className={cn("absolute inset-x-0 top-0 h-0.5 opacity-70", BAR_TONE[tone])} />
      <div className="flex items-start justify-between gap-3">
        <p className="text-[13px] font-medium text-muted-foreground">{label}</p>
        {Icon && (
          <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-lg ring-1 ring-inset", ICON_TONE[tone])}>
            <Icon className="size-4" />
          </span>
        )}
      </div>
      {loading ? <Skeleton className="mt-2 h-7 w-24" /> : <p className="kpi-value mt-1.5 text-foreground">{value}</p>}
      <div className="mt-2 flex min-h-5 items-center gap-2 text-xs">
        {typeof change === "number" && !loading && (
          <span className={cn("inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 font-semibold tabular-nums",
            up && "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300",
            down && "bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300",
            !up && !down && "bg-muted text-muted-foreground")}>
            {up ? <ArrowUpRight className="size-3" /> : down ? <ArrowDownRight className="size-3" /> : <Minus className="size-3" />}
            {Math.abs(change).toFixed(1)}%
          </span>
        )}
        {hint && <span className="truncate text-muted-foreground">{hint}</span>}
      </div>
    </Card>
  )
  return href ? <Link href={href} className="block rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">{body}</Link> : body
})
