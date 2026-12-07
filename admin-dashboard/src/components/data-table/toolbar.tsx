"use client"

import { useEffect, useRef, useState } from "react"
import { Search, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useDebounce } from "@/hooks/use-debounce"
import type { ListParams } from "@/types/api"

export interface FilterDef {
  key: string
  label: string
  options: { value: string; label: string }[]
}

export function DataToolbar({
  params,
  setParams,
  searchPlaceholder = "Search…",
  filters = [],
  dateFilter,
  children,
}: {
  params: ListParams
  setParams: (p: ListParams) => void
  searchPlaceholder?: string
  filters?: FilterDef[]
  /** adds from/to date inputs bound to these param keys */
  dateFilter?: { fromKey?: string; toKey?: string; label?: string }
  children?: React.ReactNode
}) {
  const [search, setSearch] = useState((params.search as string) ?? "")
  const debounced = useDebounce(search)
  const lastPushed = useRef((params.search as string) ?? "")
  const urlSearch = (params.search as string) ?? ""

  // Keep the box in sync when the URL changes from outside (back/forward, "Reset", links), without clobbering typing.
  useEffect(() => {
    if (urlSearch !== lastPushed.current) {
      lastPushed.current = urlSearch
      setSearch(urlSearch)
    }
  }, [urlSearch])

  useEffect(() => {
    if (urlSearch !== debounced) {
      lastPushed.current = debounced
      setParams({ search: debounced })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debounced])

  const fromKey = dateFilter?.fromKey ?? "from"
  const toKey = dateFilter?.toKey ?? "to"
  const active = filters.some((f) => params[f.key]) || !!params.search || (dateFilter && (params[fromKey] || params[toKey]))

  return (
    <div className="mb-3 flex flex-col gap-2 lg:flex-row lg:items-center">
      <div className="relative w-full lg:max-w-xs">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={searchPlaceholder}
          aria-label="Search"
          className="pl-8"
        />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {filters.map((f) => (
          <Select key={f.key} value={(params[f.key] as string) ?? "all"} onValueChange={(v) => setParams({ [f.key]: v })}>
            <SelectTrigger className="h-9 min-w-[140px]" aria-label={f.label}>
              <SelectValue placeholder={f.label} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All {f.label.toLowerCase()}</SelectItem>
              {f.options.map((o) => (
                <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        ))}
        {dateFilter && (
          <div className="flex items-center gap-1">
            <Input type="date" aria-label={`${dateFilter.label ?? "Date"} from`} className="h-9 w-[150px]" value={(params[fromKey] as string) ?? ""} onChange={(e) => setParams({ [fromKey]: e.target.value })} />
            <span className="text-muted-foreground">–</span>
            <Input type="date" aria-label={`${dateFilter.label ?? "Date"} to`} className="h-9 w-[150px]" value={(params[toKey] as string) ?? ""} onChange={(e) => setParams({ [toKey]: e.target.value })} />
          </div>
        )}
        {active && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setSearch("")
              const reset: ListParams = { search: undefined }
              filters.forEach((f) => (reset[f.key] = undefined))
              if (dateFilter) { reset[fromKey] = undefined; reset[toKey] = undefined }
              setParams(reset)
            }}
          >
            <X /> Reset
          </Button>
        )}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2 lg:ml-auto">{children}</div>}
    </div>
  )
}

/** Build select options from a string union list. */
export function opts(values: readonly string[], labels?: Record<string, string>) {
  return values.map((v) => ({ value: v, label: labels?.[v] ?? v.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase()) }))
}
