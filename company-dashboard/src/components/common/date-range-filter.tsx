"use client"

import { useState } from "react"
import { CalendarIcon } from "lucide-react"
import { format, startOfDay, subDays } from "date-fns"
import type { DateRange } from "react-day-picker"
import { Button } from "@/components/ui/button"
import { Calendar } from "@/components/ui/calendar"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { cn } from "@/lib/utils"

export type RangePreset = "today" | "7d" | "30d" | "90d" | "custom"
export interface RangeValue {
  preset: RangePreset
  from: string // yyyy-MM-dd
  to: string
}

const PRESETS: { key: Exclude<RangePreset, "custom">; label: string; days: number }[] = [
  { key: "today", label: "Today", days: 0 },
  { key: "7d", label: "7 days", days: 6 },
  { key: "30d", label: "30 days", days: 29 },
  { key: "90d", label: "90 days", days: 89 },
]

const fmt = (d: Date) => format(d, "yyyy-MM-dd")

export function rangeFromPreset(preset: Exclude<RangePreset, "custom">): RangeValue {
  const days = PRESETS.find((p) => p.key === preset)!.days
  const today = startOfDay(new Date())
  return { preset, from: fmt(subDays(today, days)), to: fmt(today) }
}

export function DateRangeFilter({ value, onChange }: { value: RangeValue; onChange: (v: RangeValue) => void }) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState<DateRange | undefined>()

  return (
    <div className="flex flex-wrap items-center gap-1 rounded-lg border bg-background p-1" role="group" aria-label="Date range">
      {PRESETS.map((p) => (
        <Button
          key={p.key}
          size="sm"
          variant={value.preset === p.key ? "default" : "ghost"}
          className="h-7 px-2.5"
          onClick={() => onChange(rangeFromPreset(p.key))}
        >
          {p.label}
        </Button>
      ))}
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button size="sm" variant={value.preset === "custom" ? "default" : "ghost"} className="h-7 px-2.5">
            <CalendarIcon className="size-3.5" />
            {value.preset === "custom" ? `${value.from} → ${value.to}` : "Custom"}
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-auto p-0" align="end">
          <Calendar
            mode="range"
            numberOfMonths={2}
            selected={draft}
            onSelect={setDraft}
            disabled={{ after: new Date() }}
          />
          <div className="flex justify-end gap-2 border-t p-2">
            <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
            <Button
              size="sm"
              disabled={!draft?.from || !draft?.to}
              className={cn()}
              onClick={() => {
                if (draft?.from && draft?.to) onChange({ preset: "custom", from: fmt(draft.from), to: fmt(draft.to) })
                setOpen(false)
              }}
            >
              Apply
            </Button>
          </div>
        </PopoverContent>
      </Popover>
    </div>
  )
}
