"use client"

import { Minus, Plus } from "lucide-react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

/** Stepper that respects MOQ / max quantity. Final limits are enforced server-side. */
export function QuantityInput({ value, onChange, min = 1, max, step = 1, disabled, className, size = "md" }: {
  value: number
  onChange: (v: number) => void
  min?: number
  max?: number
  step?: number
  disabled?: boolean
  className?: string
  size?: "sm" | "md"
}) {
  const clamp = (v: number) => Math.max(min, max ? Math.min(max, v) : v)
  const h = size === "sm" ? "h-8" : "h-10"
  return (
    <div className={cn("inline-flex items-center rounded-md border bg-background", className)}>
      <Button type="button" variant="ghost" size="icon" className={cn(h, "w-8 rounded-r-none")} disabled={disabled || value <= min} onClick={() => onChange(clamp(value - step))} aria-label="Decrease quantity"><Minus className="size-3.5" /></Button>
      <input
        type="number"
        inputMode="numeric"
        aria-label="Quantity"
        className={cn(h, "w-16 border-x bg-transparent text-center text-sm tabular-nums outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none")}
        value={value}
        min={min}
        max={max}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value) || 0)}
        onBlur={(e) => onChange(clamp(Number(e.target.value) || min))}
      />
      <Button type="button" variant="ghost" size="icon" className={cn(h, "w-8 rounded-l-none")} disabled={disabled || (!!max && value >= max)} onClick={() => onChange(clamp(value + step))} aria-label="Increase quantity"><Plus className="size-3.5" /></Button>
    </div>
  )
}
