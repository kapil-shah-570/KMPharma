import { cn } from "@/lib/utils"
import { humanize } from "@/lib/format"

type Tone = "neutral" | "info" | "success" | "warning" | "danger" | "primary"

const TONES: Record<Tone, string> = {
  neutral: "bg-muted text-foreground/75 ring-border",
  info: "bg-brand-50 text-brand-600 ring-brand-100 dark:bg-accent dark:text-brand-300 dark:ring-border",
  primary: "bg-brand-100/70 text-brand-900 ring-brand-300/60 dark:bg-brand-500/15 dark:text-brand-100 dark:ring-brand-500/30",
  success: "bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-300 dark:ring-emerald-500/25",
  warning: "bg-amber-50 text-amber-800 ring-amber-200 dark:bg-amber-500/10 dark:text-amber-300 dark:ring-amber-500/25",
  danger: "bg-red-50 text-red-700 ring-red-200 dark:bg-red-500/10 dark:text-red-300 dark:ring-red-500/25",
}
const DOTS: Record<Tone, string> = { neutral: "bg-muted-foreground/60", info: "bg-highlight", primary: "bg-brand-600 dark:bg-brand-300", success: "bg-emerald-500", warning: "bg-amber-500", danger: "bg-red-500" }

const STATUS_TONE: Record<string, Tone> = {
  // generic
  active: "success", verified: "success", completed: "success", delivered: "success", paid: "success", approved: "success",
  accepted: "success", available: "success", received: "success", resolved: "success", applied: "success", in_stock: "success",
  pending: "warning", pending_approval: "warning", requested: "warning", scheduled: "info", processing: "info", draft: "neutral",
  submitted: "info", quoted: "info", negotiating: "primary", countered: "primary", open: "primary", in_progress: "info",
  confirmed: "primary", packed: "info", shipped: "info", in_transit: "info", out_for_delivery: "info", picked: "info", created: "neutral",
  partially_fulfilled: "warning", partially_paid: "warning", issued: "info", awaiting_reply: "warning", under_review: "warning",
  pending_buyer: "warning", invited: "warning", on_hold: "warning", paused: "warning", low_stock: "warning", near_expiry: "warning",
  cancellation_requested: "warning", made_to_order: "info", credit: "info", unpaid: "warning",
  rejected: "danger", cancelled: "danger", suspended: "danger", expired: "danger", recalled: "danger", quarantined: "warning",
  damaged: "danger", failed: "danger", overdue: "danger", disputed: "danger", escalated: "danger", terminated: "danger",
  void: "neutral", inactive: "neutral", discontinued: "neutral", closed: "neutral", withdrawn: "neutral", disabled: "neutral",
  returned: "warning", refunded: "neutral", replaced: "success", out_of_stock: "danger", converted: "success",
  initiated: "danger", none: "neutral",
}

export function StatusBadge({ status, tone, label, className }: { status?: string; tone?: Tone; label?: string; className?: string }) {
  const t = tone ?? (status ? STATUS_TONE[status] : undefined) ?? "neutral"
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset",
        TONES[t],
        className,
      )}
    >
      <span aria-hidden className={cn("size-1.5 rounded-full", DOTS[t])} />
      {label ?? humanize(status)}
    </span>
  )
}
