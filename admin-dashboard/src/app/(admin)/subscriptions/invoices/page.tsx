"use client"

import { Suspense } from "react"
import { Download } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { PageHeader } from "@/components/common/page-header"
import { StatusBadge } from "@/components/common/status-badge"
import { DataTable } from "@/components/data-table/data-table"
import { DataToolbar, opts } from "@/components/data-table/toolbar"
import { ExportButton } from "@/components/data-table/export-button"
import { subscriptionInvoices } from "@/features/admin/finance"
import { useListParams } from "@/hooks/use-list-params"
import { api } from "@/lib/api/client"
import { errorMessage } from "@/lib/api/errors"
import { date, money } from "@/lib/format"

function Invoices() {
  const { params, setParams } = useListParams({ sort: "-issuedAt" })
  const list = subscriptionInvoices.useList(params)
  return (
    <>
      <DataToolbar params={params} setParams={setParams} searchPlaceholder="Invoice or company…" filters={[{ key: "status", label: "Status", options: opts(["issued", "paid", "overdue", "void"]) }]} dateFilter={{}}>
        <ExportButton onExport={(f) => subscriptionInvoices.exportFile(params, f)} />
      </DataToolbar>
      <DataTable query={list} params={params} setParams={setParams} columns={[
        { key: "n", header: "Invoice", cell: (i) => <span className="font-medium">{i.number}</span> },
        { key: "c", header: "Company", cell: (i) => i.company.name },
        { key: "p", header: "Plan", hideOnMobile: true, cell: (i) => i.plan },
        { key: "a", header: "Amount", align: "right", cell: (i) => `${money(i.amount)} + ${money(i.tax)} tax` },
        { key: "d", header: "Due", cell: (i) => date(i.dueAt) },
        { key: "pd", header: "Paid", hideOnMobile: true, cell: (i) => date(i.paidAt) },
        { key: "s", header: "Status", cell: (i) => <StatusBadge status={i.status} /> },
        { key: "x", header: <span className="sr-only">PDF</span>, align: "right", cell: (i) => <Button variant="ghost" size="icon" aria-label="Download" onClick={() => api.download(`/admin/subscriptions/invoices/${i.id}/pdf`, undefined, `${i.number}.pdf`).catch((e) => toast.error(errorMessage(e)))}><Download /></Button> },
      ]} empty={{ title: "No subscription invoices" }} />
    </>
  )
}

export default function SubInvoicesPage() { return <><PageHeader title="Subscription invoices" /><Suspense><Invoices /></Suspense></> }
