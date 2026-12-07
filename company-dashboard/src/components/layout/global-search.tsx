"use client"

import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { keepPreviousData, useQuery } from "@tanstack/react-query"
import { Building2, ClipboardList, Loader2, Package, Search, ShoppingCart } from "lucide-react"
import { Button } from "@/components/ui/button"
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command"
import { api } from "@/lib/api/client"
import { useDebounce } from "@/hooks/use-debounce"

interface SearchResults {
  products: { id: string; name: string; sku: string }[]
  orders: { id: string; number: string; buyerName: string }[]
  customers: { id: string; name: string; type: string }[]
  rfqs: { id: string; number: string; title: string }[]
}

export function GlobalSearch() {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState("")
  const query = useDebounce(q, 250)
  const router = useRouter()

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault()
        setOpen((o) => !o)
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])

  const results = useQuery({
    queryKey: ["global-search", query],
    queryFn: ({ signal }) => api.get<SearchResults>("/company/search", { params: { q: query.trim(), limit: 5 }, signal }),
    enabled: open && query.trim().length >= 1,
    placeholderData: keepPreviousData,
  })

  const go = (href: string) => {
    setOpen(false)
    setQ("")
    router.push(href)
  }
  const r = results.data

  return (
    <>
      <Button variant="outline" aria-label="Search" className="size-9 justify-center p-0 text-muted-foreground sm:h-9 sm:w-64 sm:justify-start sm:gap-2 sm:px-3" onClick={() => setOpen(true)}>
        <Search className="size-4" />
        <span className="hidden sm:inline">Search products, orders…</span>
        <kbd className="ml-auto hidden rounded border bg-muted px-1.5 text-[10px] font-medium sm:inline">⌘K</kbd>
      </Button>
      <CommandDialog open={open} onOpenChange={setOpen} shouldFilter={false} title="Search">
        <CommandInput placeholder="Search products, orders, customers, RFQs…" value={q} onValueChange={setQ} />
        <CommandList>
          {results.isFetching && <div className="flex items-center gap-2 p-4 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Searching…</div>}
          {query.trim().length >= 1 && !results.isFetching && <CommandEmpty>No results for “{query}”.</CommandEmpty>}
          {query.trim().length < 1 && <div className="p-4 text-sm text-muted-foreground">Start typing to search.</div>}
          {!!r?.products.length && (
            <CommandGroup heading="Products">
              {r.products.map((p) => (
                <CommandItem key={p.id} value={`p-${p.id}`} onSelect={() => go(`/products/${p.id}`)}>
                  <Package /> {p.name} <span className="ml-auto text-xs text-muted-foreground">{p.sku}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          )}
          {!!r?.orders.length && (
            <CommandGroup heading="Orders">
              {r.orders.map((o) => (
                <CommandItem key={o.id} value={`o-${o.id}`} onSelect={() => go(`/orders/${o.id}`)}>
                  <ShoppingCart /> {o.number} <span className="ml-auto text-xs text-muted-foreground">{o.buyerName}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          )}
          {!!r?.customers.length && (
            <CommandGroup heading="Customers">
              {r.customers.map((c) => (
                <CommandItem key={c.id} value={`c-${c.id}`} onSelect={() => go(`/customers/${c.id}`)}>
                  <Building2 /> {c.name} <span className="ml-auto text-xs capitalize text-muted-foreground">{c.type}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          )}
          {!!r?.rfqs.length && (
            <CommandGroup heading="RFQs">
              {r.rfqs.map((x) => (
                <CommandItem key={x.id} value={`r-${x.id}`} onSelect={() => go(`/rfqs/${x.id}`)}>
                  <ClipboardList /> {x.number} <span className="ml-auto truncate text-xs text-muted-foreground">{x.title}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          )}
        </CommandList>
      </CommandDialog>
    </>
  )
}
