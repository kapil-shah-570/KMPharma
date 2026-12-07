import { BadgeCheck } from "lucide-react"
import { cn } from "@/lib/utils"

export function VerifiedBadge({ verified, className, label = true }: { verified: boolean; className?: string; label?: boolean }) {
  if (!verified) return null
  return (
    <span className={cn("inline-flex items-center gap-0.5 text-xs font-medium text-primary", className)} title="License verified by marketplace compliance">
      <BadgeCheck className="size-3.5" aria-hidden /> {label ? "Verified" : <span className="sr-only">Verified</span>}
    </span>
  )
}
