"use client"

import { useRef } from "react"
import { cn } from "@/lib/utils"

/** Six single-digit boxes: auto-advance, backspace to previous, paste a full code, mobile numeric keypad. */
export function OtpInput({ value, onChange, disabled, autoFocus, invalid, onComplete }: { value: string; onChange: (v: string) => void; disabled?: boolean; autoFocus?: boolean; invalid?: boolean; onComplete?: (v: string) => void }) {
  const refs = useRef<(HTMLInputElement | null)[]>([])
  const digits = Array.from({ length: 6 }, (_, i) => value[i] ?? "")
  const set = (next: string) => {
    const clean = next.replace(/\D/g, "").slice(0, 6)
    onChange(clean)
    if (clean.length === 6) onComplete?.(clean)
  }
  return (
    <div className="flex justify-between gap-2" role="group" aria-label="6-digit code">
      {digits.map((d, i) => (
        <input
          key={i}
          ref={(el) => { refs.current[i] = el }}
          value={d}
          disabled={disabled}
          autoFocus={autoFocus && i === 0}
          inputMode="numeric"
          autoComplete={i === 0 ? "one-time-code" : "off"}
          aria-label={`Digit ${i + 1}`}
          aria-invalid={invalid || undefined}
          maxLength={6}
          className={cn(
            "h-12 w-full min-w-0 rounded-lg border border-input bg-card text-center text-xl font-semibold tabular-nums text-foreground shadow-xs outline-none transition-colors",
            "focus:border-highlight focus:ring-[3px] focus:ring-highlight/25 disabled:opacity-50",
            invalid && "border-destructive focus:border-destructive focus:ring-destructive/20",
            d && "border-brand-300 bg-brand-50/60 dark:bg-accent/40",
          )}
          onChange={(e) => {
            const v = e.target.value.replace(/\D/g, "")
            if (v.length > 1) { set(v); refs.current[Math.min(5, v.length - 1)]?.focus(); return }
            const arr = digits.slice(); arr[i] = v; set(arr.join(""))
            if (v && i < 5) refs.current[i + 1]?.focus()
          }}
          onKeyDown={(e) => {
            if (e.key === "Backspace" && !digits[i] && i > 0) refs.current[i - 1]?.focus()
            if (e.key === "ArrowLeft" && i > 0) refs.current[i - 1]?.focus()
            if (e.key === "ArrowRight" && i < 5) refs.current[i + 1]?.focus()
          }}
          onPaste={(e) => { e.preventDefault(); set(e.clipboardData.getData("text")); refs.current[5]?.focus() }}
        />
      ))}
    </div>
  )
}
