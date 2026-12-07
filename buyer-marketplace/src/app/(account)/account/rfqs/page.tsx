"use client"

import { Suspense } from "react"
import Link from "next/link"
import { Plus } from "lucide-react"
import { Button } from "@/components/ui/button"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { Can } from "@/components/common/can"
import { DataTable } from "@/components/data-table/data-table"
import { DataToolbar, opts } from "@/components/data-table/toolbar"
import { rfqs } from "@/features/rfqs/api"
import { useListParams } from "@/hooks/use-list-params"
import { date, num } from "@/lib/format"
import { PERMISSIONS } from "@/lib/permissions"

function List() {
  const { params, setParams } = useListParams({ sort: "-createdAt" })
  const list = rfqs.useList(params)
  return (
    <>
      <DataToolbar params={params} setParams={setParams} searchPlaceholder="RFQ title, number or product…" filters={[{ key: "status", label: "Status", options: opts(["draft", "open", "quoted", "negotiating", "accepted", "converted", "closed", "cancelled", "expired"]) }]} />
      <DataTable query={list} params={params} setParams={setParams} rowHref={(r) => `/account/rfqs/${r.id}`} columns={[
        { key: "t", header: "RFQ", cell: (r) => <div><Link href={`/account/rfqs/${r.id}`} className="font-medium hover:underline">{r.title}</Link><p className="text-xs text-muted-foreground">{r.number} · {date(r.createdAt)}</p></div> },
        { key: "i", header: "Items", align: "right", cell: (r) => num(r.items.length) },
        { key: "s", header: "Suppliers", hideOnMobile: true, cell: (r) => r.openToAllVerified ? "All verified" : `${r.invitedSuppliers.filter((s) => s.responded).length}/${r.invitedSuppliers.length} responded` },
        { key: "q", header: "Quotes", align: "right", cell: (r) => <b>{num(r.quotationCount)}</b> },
        { key: "e", header: "Closes", hideOnMobile: true, cell: (r) => date(r.expiresAt) },
        { key: "st", header: "Status", cell: (r) => <StatusBadge status={r.status} /> },
      ]} empty={{ title: "No RFQs yet", description: "Request quotations from multiple suppliers for bulk or hard-to-find products.", action: <Button asChild><Link href="/account/rfqs/new">Create RFQ</Link></Button> }} />
    </>
  )
}

export default function RfqsPage() {
  return (
    <>
      <PageHeader title="RFQs & quotations" description="Request, review and negotiate quotations." actions={<Can permission={PERMISSIONS.rfqManage}><Button asChild><Link href="/account/rfqs/new"><Plus /> New RFQ</Link></Button></Can>} />
      <Suspense><List /></Suspense>
    </>
  )
}
