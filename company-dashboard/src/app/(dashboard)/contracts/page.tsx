"use client"

import { Suspense } from "react"
import Link from "next/link"
import { Plus } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Progress } from "@/components/ui/progress"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { Can } from "@/components/common/can"
import { DataTable } from "@/components/data-table/data-table"
import { DataToolbar, opts } from "@/components/data-table/toolbar"
import { contracts } from "@/features/contracts/api"
import { useListParams } from "@/hooks/use-list-params"
import { date, num } from "@/lib/format"
import { PERMISSIONS } from "@/lib/permissions"
import { differenceInDays, parseISO } from "date-fns"

function Contracts() {
  const { params, setParams } = useListParams({ sort: "endsAt" })
  const list = contracts.useList(params)
  return (
    <>
      <DataToolbar params={params} setParams={setParams} searchPlaceholder="Search contract or buyer…" filters={[
        { key: "status", label: "Status", options: opts(["draft", "pending_buyer", "active", "expired", "terminated"]) },
        { key: "expiringWithin", label: "Expiring", options: [{ value: "30", label: "Within 30 days" }, { value: "90", label: "Within 90 days" }] },
      ]} />
      <DataTable
        query={list}
        params={params}
        setParams={setParams}
        rowHref={(c) => `/contracts/${c.id}`}
        columns={[
          { key: "t", header: "Contract", cell: (c) => <div><Link href={`/contracts/${c.id}`} className="font-medium hover:underline">{c.title}</Link><p className="text-xs text-muted-foreground">{c.number}</p></div> },
          { key: "c", header: "Buyer", cell: (c) => c.customer.name },
          { key: "p", header: "Products", align: "right", hideOnMobile: true, cell: (c) => num(c.items.length) },
          {
            key: "term", header: "Term", sort: "endsAt", hideOnMobile: true,
            cell: (c) => {
              const d = differenceInDays(parseISO(c.endsAt), new Date())
              return <div>{date(c.startsAt)} – {date(c.endsAt)}{c.status === "active" && d <= c.renewalReminderDays && <p className="text-xs text-amber-700">Renewal due in {d} days</p>}</div>
            },
          },
          { key: "f", header: "Fulfilment", hideOnMobile: true, cell: (c) => c.fulfilment ? <div className="min-w-28"><Progress value={Math.min(c.fulfilment.progressPct, 100)} className="h-1.5" /><p className="mt-1 text-xs tabular-nums">{c.fulfilment.progressPct.toFixed(0)}%</p></div> : "—" },
          { key: "s", header: "Status", cell: (c) => <StatusBadge status={c.status} /> },
        ]}
        empty={{ title: "No contracts", description: "Create long-term supply agreements with contract pricing and commitments." }}
      />
    </>
  )
}

export default function ContractsPage() {
  return (
    <>
      <PageHeader title="Contracts" description="Long-term supply agreements with buyers." actions={<Can permission={PERMISSIONS.contractsWrite}><Button asChild><Link href="/contracts/new"><Plus /> New contract</Link></Button></Can>} />
      <Suspense><Contracts /></Suspense>
    </>
  )
}
