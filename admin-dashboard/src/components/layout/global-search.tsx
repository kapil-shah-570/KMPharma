"use client"

import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { keepPreviousData, useQuery } from "@tanstack/react-query"
import { Building2, Loader2, Package, Search, ShoppingCart, Users } from "lucide-react"
import { Button } from "@/components/ui/button"
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command"
import { api } from "@/lib/api/client"
import { useDebounce } from "@/hooks/use-debounce"

interface Results {
  companies: { id: string; name: string; status: string }[]
  buyers: { id: string; name: string; type: string }[]
  products: { id: string; name: string; company: string }[]
  orders: { id: string; number: string; buyer: string }[]
}

/** Results are filtered server-side to modules the admin can access. */
export function GlobalSearch() {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState("")
  const query = useDebounce(q, 250)
  const router = useRouter()
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setOpen((o) => !o) } }
    window.addEventListener("keydown", k)
    return () => window.removeEventListener("keydown", k)
  }, [])
  const r = useQuery({ queryKey: ["admin-search", query], queryFn: ({ signal }) => api.get<Results>("/admin/search", { params: { q: query.trim(), limit: 5 }, signal }), enabled: open && query.trim().length >= 1, placeholderData: keepPreviousData })
  const go = (h: string) => { setOpen(false); setQ(""); router.push(h) }
  const d = r.data
  return (
    <>
      <Button variant="outline" aria-label="Search" className="size-9 justify-center p-0 text-muted-foreground sm:w-72 sm:justify-start sm:gap-2 sm:px-3" onClick={() => setOpen(true)}>
        <Search className="size-4 shrink-0" /><span className="hidden min-w-0 truncate sm:inline">Search companies, buyers, orders…</span><kbd className="ml-auto hidden shrink-0 rounded border bg-muted px-1.5 text-[10px] sm:inline">⌘K</kbd>
      </Button>
      <CommandDialog open={open} onOpenChange={setOpen} shouldFilter={false} title="Search">
        <CommandInput placeholder="Name, PAN, license, SKU, order number…" value={q} onValueChange={setQ} />
        <CommandList>
          {r.isFetching && <div className="flex items-center gap-2 p-4 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Searching…</div>}
          {query.trim().length >= 1 && !r.isFetching && <CommandEmpty>No results.</CommandEmpty>}
          {!!d?.companies.length && <CommandGroup heading="Companies">{d.companies.map((x) => <CommandItem key={x.id} value={"c" + x.id} onSelect={() => go(`/companies/${x.id}`)}><Building2 /> {x.name}<span className="ml-auto text-xs capitalize text-muted-foreground">{x.status}</span></CommandItem>)}</CommandGroup>}
          {!!d?.buyers.length && <CommandGroup heading="Buyers">{d.buyers.map((x) => <CommandItem key={x.id} value={"b" + x.id} onSelect={() => go(`/buyers/${x.id}`)}><Users /> {x.name}<span className="ml-auto text-xs text-muted-foreground">{x.type.replace(/_/g, " ")}</span></CommandItem>)}</CommandGroup>}
          {!!d?.products.length && <CommandGroup heading="Products">{d.products.map((x) => <CommandItem key={x.id} value={"p" + x.id} onSelect={() => go(`/products/${x.id}`)}><Package /> {x.name}<span className="ml-auto text-xs text-muted-foreground">{x.company}</span></CommandItem>)}</CommandGroup>}
          {!!d?.orders.length && <CommandGroup heading="Orders">{d.orders.map((x) => <CommandItem key={x.id} value={"o" + x.id} onSelect={() => go(`/orders/${x.id}`)}><ShoppingCart /> {x.number}<span className="ml-auto text-xs text-muted-foreground">{x.buyer}</span></CommandItem>)}</CommandGroup>}
        </CommandList>
      </CommandDialog>
    </>
  )
}
