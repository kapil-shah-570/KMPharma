"use client"

import { Star } from "lucide-react"
import { cn } from "@/lib/utils"

export function StarRating({ value, onChange, label, size = "md" }: { value: number; onChange?: (v: number) => void; label: string; size?: "sm" | "md" }) {
  const s = size === "sm" ? "size-3.5" : "size-6"
  if (!onChange) return <span className="inline-flex" aria-label={`${label}: ${value} of 5`}>{[1, 2, 3, 4, 5].map((i) => <Star key={i} className={cn(s, i <= value ? "fill-amber-400 text-amber-400" : "text-muted-foreground/40")} />)}</span>
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex gap-1">
      {[1, 2, 3, 4, 5].map((i) => (
        <button key={i} type="button" role="radio" aria-checked={value === i} aria-label={`${i} star${i > 1 ? "s" : ""}`} onClick={() => onChange(i)} className="rounded focus-visible:outline-2 focus-visible:outline-ring">
          <Star className={cn(s, i <= value ? "fill-amber-400 text-amber-400" : "text-muted-foreground/40 hover:text-amber-300")} />
        </button>
      ))}
    </div>
  )
}
