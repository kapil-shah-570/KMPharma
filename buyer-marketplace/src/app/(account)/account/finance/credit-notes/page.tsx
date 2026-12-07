"use client"

import { Suspense, useState } from "react"
import Link from "next/link"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { DataTable } from "@/components/data-table/data-table"
import { creditNotes, refunds } from "@/features/finance/api"
import { date, money } from "@/lib/format"

function Lists() {
  const [cnPage, setCnPage] = useState(1)
  const [rfPage, setRfPage] = useState(1)
  const cn = creditNotes.useList({ page: cnPage, sort: "-issuedAt" })
  const rf = refunds.useList({ page: rfPage, sort: "-createdAt" })
  return (
    <Tabs defaultValue="cn">
      <TabsList><TabsTrigger value="cn">Credit notes</TabsTrigger><TabsTrigger value="rf">Refunds</TabsTrigger></TabsList>
      <TabsContent value="cn" className="mt-4">
        <DataTable query={cn} params={{ page: cnPage }} setParams={(p) => p.page && setCnPage(Number(p.page))} columns={[
          { key: "n", header: "Credit note", cell: (c) => <span className="font-medium">{c.number}</span> },
          { key: "s", header: "Supplier", cell: (c) => c.supplier.name },
          { key: "i", header: "Invoice", cell: (c) => c.invoice.number },
          { key: "r", header: "Reason", hideOnMobile: true, cell: (c) => <span className="line-clamp-1 max-w-64">{c.reason}</span> },
          { key: "d", header: "Issued", cell: (c) => date(c.issuedAt) },
          { key: "a", header: "Amount", align: "right", cell: (c) => money(c.amount) },
          { key: "st", header: "Status", cell: (c) => <StatusBadge status={c.status} /> },
        ]} empty={{ title: "No credit notes" }} />
      </TabsContent>
      <TabsContent value="rf" className="mt-4">
        <DataTable query={rf} params={{ page: rfPage }} setParams={(p) => p.page && setRfPage(Number(p.page))} columns={[
          { key: "r", header: "Reference", cell: (r) => <span className="font-mono text-sm">{r.reference}</span> },
          { key: "o", header: "Order", cell: (r) => <Link href={`/account/orders/${r.order.id}`} className="hover:underline">{r.order.number}</Link> },
          { key: "s", header: "Supplier", cell: (r) => r.supplier.name },
          { key: "re", header: "Reason", hideOnMobile: true, cell: (r) => r.reason },
          { key: "d", header: "Requested", cell: (r) => date(r.createdAt) },
          { key: "a", header: "Amount", align: "right", cell: (r) => money(r.amount) },
          { key: "st", header: "Status", cell: (r) => <StatusBadge status={r.status} /> },
        ]} empty={{ title: "No refunds" }} />
      </TabsContent>
    </Tabs>
  )
}

export default function CreditNotesPage() { return <><PageHeader title="Credit notes & refunds" /><Suspense><Lists /></Suspense></> }
