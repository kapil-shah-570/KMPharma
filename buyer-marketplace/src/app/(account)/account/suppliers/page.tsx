"use client"

import { Suspense, useState } from "react"
import Link from "next/link"
import { Heart, History, MessageSquare, Star } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Switch } from "@/components/ui/switch"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { Can } from "@/components/common/can"
import { DataTable } from "@/components/data-table/data-table"
import { DataToolbar } from "@/components/data-table/toolbar"
import { VerifiedBadge } from "@/components/marketplace/verified-badge"
import { useToggleFavourite } from "@/features/marketplace/api"
import { useStartConversation } from "@/features/messages/api"
import { mySuppliers, useSetPreferred, useSupplierHistory } from "@/features/suppliers/api"
import { useListParams } from "@/hooks/use-list-params"
import { date, humanize, money, num, pct } from "@/lib/format"
import { PERMISSIONS } from "@/lib/permissions"

function HistorySheet({ id, name, onClose }: { id?: string; name?: string; onClose: () => void }) {
  const h = useSupplierHistory(id)
  return (
    <Sheet open={!!id} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
        <SheetHeader><SheetTitle>Purchasing history — {name}</SheetTitle></SheetHeader>
        <div className="space-y-6 px-4 pb-6">
          <div>
            <p className="mb-2 text-sm font-medium">Top products</p>
            <Table><TableHeader><TableRow><TableHead>Product</TableHead><TableHead className="text-right">Qty</TableHead><TableHead className="text-right">Spend</TableHead></TableRow></TableHeader>
              <TableBody>{h.data?.topProducts.map((p) => <TableRow key={p.name}><TableCell>{p.name}</TableCell><TableCell className="text-right tabular-nums">{num(p.qty)}</TableCell><TableCell className="text-right tabular-nums">{money(p.spend)}</TableCell></TableRow>)}</TableBody></Table>
          </div>
          <div>
            <p className="mb-2 text-sm font-medium">Orders</p>
            <ul className="divide-y text-sm">{h.data?.orders.map((o) => <li key={o.id} className="flex items-center justify-between gap-2 py-2"><Link href={`/account/orders/${o.id}`} className="hover:underline">{o.number}</Link><span className="text-muted-foreground">{date(o.placedAt)}</span><span className="tabular-nums">{money(o.total)}</span><StatusBadge status={o.status} /></li>)}</ul>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  )
}

function Suppliers() {
  const { params, setParams } = useListParams({ sort: "-stats.spend" })
  const list = mySuppliers.useList(params)
  const preferred = useSetPreferred()
  const fav = useToggleFavourite("suppliers")
  const chat = useStartConversation()
  const [hist, setHist] = useState<{ id: string; name: string }>()
  return (
    <>
      <DataToolbar params={params} setParams={setParams} searchPlaceholder="Search your suppliers…" filters={[
        { key: "relation", label: "Relation", options: [{ value: "favourite", label: "Favourites" }, { value: "preferred", label: "Preferred" }, { value: "purchased", label: "Purchased from" }] },
        { key: "type", label: "Type", options: [{ value: "manufacturer", label: "Manufacturers" }, { value: "pharmaceutical_company", label: "Pharmaceutical companies" }, { value: "authorized_distributor", label: "Verified distributors" }] },
      ]}>
        <Button asChild variant="outline"><Link href="/suppliers">Discover suppliers</Link></Button>
      </DataToolbar>
      <DataTable query={list} params={params} setParams={setParams} columns={[
        { key: "n", header: "Supplier", cell: (s) => <div><Link href={`/suppliers/${s.slug}`} className="inline-flex items-center gap-1 font-medium hover:underline">{s.name} <VerifiedBadge verified={s.verified} label={false} /></Link><p className="text-xs text-muted-foreground">{humanize(s.type)} · {s.location.city}</p></div> },
        { key: "o", header: "Orders", align: "right", cell: (s) => num(s.stats.orders) },
        { key: "sp", header: "Spend", align: "right", sort: "stats.spend", cell: (s) => money(s.stats.spend) },
        { key: "l", header: "Last order", hideOnMobile: true, cell: (s) => date(s.stats.lastOrderAt) },
        { key: "ot", header: "On-time", hideOnMobile: true, align: "right", cell: (s) => pct(s.stats.onTimeRate) },
        { key: "r", header: "Rating", hideOnMobile: true, cell: (s) => s.rating ? <span className="inline-flex items-center gap-1"><Star className="size-3.5 fill-amber-400 text-amber-400" /> {s.rating.average.toFixed(1)}</span> : "—" },
        { key: "p", header: "Preferred", cell: (s) => <Can permission={PERMISSIONS.suppliersManage} fallback={s.isPreferred ? "Yes" : "No"}><Switch aria-label={`Preferred: ${s.name}`} checked={!!s.isPreferred} onCheckedChange={(v) => preferred.mutate({ supplierId: s.id, preferred: v })} /></Can> },
        { key: "a", header: <span className="sr-only">Actions</span>, align: "right", cell: (s) => (
          <div className="flex justify-end gap-1">
            <Button variant="ghost" size="icon" aria-label="Purchase history" onClick={() => setHist({ id: s.id, name: s.name })}><History /></Button>
            <Button variant="ghost" size="icon" aria-label="Message" onClick={() => chat.mutate({ type: "supplier", participantId: s.id })}><MessageSquare /></Button>
            <Button variant="ghost" size="icon" aria-label={s.isFavourite ? "Remove favourite" : "Add favourite"} onClick={() => fav.mutate({ id: s.id, favourite: !s.isFavourite })}><Heart className={s.isFavourite ? "fill-red-500 text-red-500" : ""} /></Button>
          </div>
        ) },
      ]} empty={{ title: "No suppliers yet", description: "Suppliers you favourite or buy from appear here.", action: <Button asChild><Link href="/suppliers">Browse verified suppliers</Link></Button> }} />
      <HistorySheet id={hist?.id} name={hist?.name} onClose={() => setHist(undefined)} />
    </>
  )
}

export default function MySuppliersPage() {
  return <><PageHeader title="Suppliers" description="Favourite and preferred suppliers. Preferred suppliers rank first in search and comparisons for your team." /><Suspense><Suppliers /></Suspense></>
}
