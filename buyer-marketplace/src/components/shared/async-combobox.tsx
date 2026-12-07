"use client"

import { useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { Check, ChevronsUpDown, Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { api } from "@/lib/api/client"
import { useDebounce } from "@/hooks/use-debounce"
import { cn } from "@/lib/utils"

export interface Option<T = unknown> {
  value: string
  label: string
  hint?: string
  raw?: T
}

interface AsyncComboboxProps<T> {
  endpoint: string
  toOption: (row: T) => Option<T>
  value?: string
  /** label to show for the current value before options load */
  valueLabel?: string
  onChange: (value: string, option?: Option<T>) => void
  placeholder?: string
  extraParams?: Record<string, string | number | boolean>
  disabled?: boolean
  className?: string
  "aria-label"?: string
}

/** Server-searched select. Used for product/customer/warehouse/batch pickers. */
export function AsyncCombobox<T>({ endpoint, toOption, value, valueLabel, onChange, placeholder = "Search…", extraParams, disabled, className, ...rest }: AsyncComboboxProps<T>) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState("")
  const q = useDebounce(search, 250)
  const [selectedLabel, setSelectedLabel] = useState<string | undefined>(valueLabel)

  const res = useQuery({
    queryKey: ["combobox", endpoint, q, extraParams],
    queryFn: () => api.list<T>(endpoint, { search: q, limit: 20, ...extraParams }),
    enabled: open,
  })
  const options = (res.data?.items ?? []).map(toOption)
  const label = options.find((o) => o.value === value)?.label ?? selectedLabel ?? valueLabel

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" role="combobox" aria-expanded={open} aria-label={rest["aria-label"]} disabled={disabled} className={cn("w-full justify-between font-normal", !value && "text-muted-foreground", className)}>
          <span className="truncate">{value && label ? label : placeholder}</span>
          <ChevronsUpDown className="opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[--radix-popover-trigger-width] min-w-72 p-0" align="start">
        <Command shouldFilter={false}>
          <CommandInput placeholder={placeholder} value={search} onValueChange={setSearch} />
          <CommandList>
            {res.isFetching && <div className="flex items-center gap-2 p-3 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Loading…</div>}
            {!res.isFetching && <CommandEmpty>No matches.</CommandEmpty>}
            <CommandGroup>
              {options.map((o) => (
                <CommandItem
                  key={o.value}
                  value={o.value}
                  onSelect={() => {
                    onChange(o.value, o)
                    setSelectedLabel(o.label)
                    setOpen(false)
                  }}
                >
                  <Check className={cn("size-4", value === o.value ? "opacity-100" : "opacity-0")} />
                  <span className="truncate">{o.label}</span>
                  {o.hint && <span className="ml-auto truncate text-xs text-muted-foreground">{o.hint}</span>}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
