import { date } from "@/lib/format"
import { cn } from "@/lib/utils"

export function ExpiryCell({ expiresAt, days }: { expiresAt: string; days: number }) {
  return (
    <div className={cn("tabular-nums", days < 0 ? "text-destructive" : days <= 90 ? "text-amber-700" : "")}>
      {date(expiresAt)}
      <p className="text-xs">{days < 0 ? "Expired" : `${days} days`}</p>
    </div>
  )
}
