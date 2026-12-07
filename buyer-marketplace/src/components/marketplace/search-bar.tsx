"use client"

import { useEffect, useRef, useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { Search } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useSearchSuggestions } from "@/features/marketplace/api"
import { useDebounce } from "@/hooks/use-debounce"
import { cn } from "@/lib/utils"

export const SEARCH_FIELDS = [
  { value: "all", label: "All" },
  { value: "name", label: "Product name" },
  { value: "generic", label: "Generic name" },
  { value: "brand", label: "Brand" },
  { value: "manufacturer", label: "Manufacturer" },
  { value: "category", label: "Category" },
]

export function SearchBar({ className, size = "md" }: { className?: string; size?: "md" | "lg" }) {
  const sp = useSearchParams()
  const router = useRouter()
  const [q, setQ] = useState(sp.get("q") ?? "")
  const [field, setField] = useState(sp.get("field") ?? "all")
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const dq = useDebounce(q, 200)
  const s = useSearchSuggestions(dq, field)
  const boxRef = useRef<HTMLDivElement>(null)
  const urlQ = sp.get("q") ?? ""
  const urlField = sp.get("field") ?? "all"

  // Reflect URL changes (back/forward, suggestion links, header vs. page search) in the input.
  useEffect(() => {
    setQ(urlQ)
    setField(urlField)
    setActive(-1)
  }, [urlQ, urlField])

  useEffect(() => {
    const onClick = (e: MouseEvent) => { if (!boxRef.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener("mousedown", onClick)
    return () => document.removeEventListener("mousedown", onClick)
  }, [])

  const options: { label: string; hint: string; href: string }[] = [
    ...(s.data?.products ?? []).slice(0, 5).map((p) => ({ label: p.name, hint: `${p.genericName} · ${p.manufacturer}`, href: `/products/${p.slug}` })),
    ...(s.data?.generics ?? []).slice(0, 3).map((g) => ({ label: g, hint: "Generic", href: `/search?q=${encodeURIComponent(g)}&field=generic` })),
    ...(s.data?.brands ?? []).slice(0, 3).map((b) => ({ label: b, hint: "Brand", href: `/search?q=${encodeURIComponent(b)}&field=brand` })),
    ...(s.data?.manufacturers ?? []).slice(0, 3).map((m) => ({ label: m, hint: "Manufacturer", href: `/search?manufacturer=${encodeURIComponent(m)}` })),
    ...(s.data?.categories ?? []).slice(0, 3).map((c) => ({ label: c.name, hint: "Category", href: `/search?category=${c.slug}` })),
  ]

  function submit(e?: React.FormEvent) {
    e?.preventDefault()
    setOpen(false)
    if (active >= 0 && options[active]) return router.push(options[active].href)
    const params = new URLSearchParams()
    if (q.trim()) params.set("q", q.trim())
    if (field !== "all") params.set("field", field)
    router.push(`/search?${params.toString()}`)
  }

  const h = size === "lg" ? "h-12" : "h-10"
  return (
    <div ref={boxRef} className={cn("relative w-full", className)}>
      <form onSubmit={submit} role="search" className={cn("flex w-full overflow-hidden rounded-lg border bg-background shadow-xs focus-within:ring-2 focus-within:ring-ring/40", h)}>
        <Select value={field} onValueChange={setField}>
          <SelectTrigger aria-label="Search by" className={cn("hidden w-[150px] shrink-0 rounded-none border-0 border-r bg-muted/40 shadow-none focus-visible:ring-0 sm:flex", size === "lg" ? "!h-12" : "!h-10")}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>{SEARCH_FIELDS.map((f) => <SelectItem key={f.value} value={f.value}>{f.label}</SelectItem>)}</SelectContent>
        </Select>
        <input
          value={q}
          onChange={(e) => { setQ(e.target.value); setOpen(true); setActive(-1) }}
          onFocus={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(a + 1, options.length - 1)) }
            if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, -1)) }
            if (e.key === "Escape") setOpen(false)
          }}
          placeholder="Search medicines by name, generic, brand or manufacturer…"
          aria-label="Search products"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={open && options.length > 0}
          aria-controls="search-suggestions"
          className="min-w-0 flex-1 bg-transparent px-3 text-sm outline-none"
        />
        <Button type="submit" className={cn("rounded-none px-4", h)} aria-label="Search"><Search /><span className="hidden md:inline">Search</span></Button>
      </form>
      {open && dq.trim().length >= 1 && options.length > 0 && (
        <ul id="search-suggestions" role="listbox" className="absolute inset-x-0 top-full z-50 mt-1 max-h-96 overflow-auto rounded-lg border bg-popover p-1 shadow-lg">
          {options.map((o, i) => (
            <li key={o.href + i} role="option" aria-selected={i === active}>
              <button type="button" onMouseEnter={() => setActive(i)} onClick={() => { setOpen(false); router.push(o.href) }} className={cn("flex w-full items-center justify-between gap-3 rounded-md px-3 py-2 text-left text-sm", i === active && "bg-accent")}>
                <span className="truncate">{o.label}</span>
                <span className="shrink-0 truncate text-xs text-muted-foreground">{o.hint}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
